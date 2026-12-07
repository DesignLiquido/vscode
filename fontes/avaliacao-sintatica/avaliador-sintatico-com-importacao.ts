import * as vscode from "vscode";
import {
    AcessoMetodo,
    AvaliadorSintatico,
    Chamada,
    Classe,
    Comentario,
    Const,
    ConstrutoInterface,
    Declaracao,
    FuncaoDeclaracao,
    Literal,
    RetornoAvaliadorSintaticoInterface,
    RetornoLexadorInterface,
    SimboloInterface,
    Var,
    Variavel
} from "@designliquido/delegua";
import { InterfaceDeclaracao } from "@designliquido/delegua/declaracoes";
import { InformacaoElementoSintatico } from "@designliquido/delegua/informacao-elemento-sintatico";
import { FuncaoPadrao } from "@designliquido/delegua/interpretador/estruturas";

import tiposDeSimbolos from "@designliquido/delegua/tipos-de-simbolos/delegua";

import { ImportarBiblioteca, ModuloDeclaracoes } from "../construtos";
import { ClasseDeModulo } from "../interpretador/estruturas";
import {
    componenteDeClasse,
    componenteDeFuncaoPadrao,
    registrarBibliotecaDelegua,
    tiparChamadaDeModulo,
} from "./tipagem-bibliotecas";
import { ehCaminhoRelativo, ImportadorExtensao } from "../importador";
import { PacoteNaoEncontradoErro } from "../importador/importador-extensao";

/**
 * Importações de arquivos Delégua: caminhos terminados em `.delegua` ou
 * caminhos relativos (`./` ou `../`), que podem omitir a extensão.
 * Os demais caminhos são tratados como bibliotecas.
 */
function ehImportacaoArquivoDelegua(literalCaminho: Literal): boolean {
    const caminhoTexto = String(literalCaminho.valor);
    return caminhoTexto.endsWith('.delegua') || ehCaminhoRelativo(caminhoTexto);
}

export class AvaliadorSintaticoComImportacao extends AvaliadorSintatico {
    tiposDefinidosPorBibliotecas: {
        [nomeTipo: string]: ClasseDeModulo;
    };
    importador: ImportadorExtensao;
    arquivosImportados: string[];
    modoLair: boolean;
    diagnosticos?: vscode.DiagnosticCollection;
    contextoLiquidoHabilitado: boolean;

    constructor(importador: ImportadorExtensao) {
        super();
        this.tiposDefinidosPorBibliotecas = {};
        this.arquivosImportados = [];
        this.importador = importador;
        this.contextoLiquidoHabilitado = false;
    }

    definirContextoLiquido(habilitado: boolean): void {
        this.contextoLiquidoHabilitado = habilitado;
    }

    override async finalizarChamada(entidadeChamada: ConstrutoInterface, tipoPrimitiva?: string | undefined): Promise<Chamada> {
        const chamadaResolvida = await super.finalizarChamada(entidadeChamada, tipoPrimitiva);
        tiparChamadaDeModulo(this, chamadaResolvida);
        return chamadaResolvida;
    }

    protected importarFuncaoPadraoComoComponente(dadosComponente: any, nomeComponente: string) {
        return componenteDeFuncaoPadrao(dadosComponente as FuncaoPadrao, nomeComponente);
    }

    protected criarComponenteDeClasse(nomeModulo: string, nome: string, classe: any): InformacaoElementoSintatico {
        return componenteDeClasse(this, nomeModulo, nome, classe);
    }

    protected importarBibliotecaNode(literalCaminho: Literal): ImportarBiblioteca {
        const caminhoTexto = String(literalCaminho.valor);
        registrarBibliotecaDelegua(this, caminhoTexto);

        return new ImportarBiblioteca(
            literalCaminho.hashArquivo,
            literalCaminho.linha,
            caminhoTexto
        );
    }

    protected async logicaComumImportacaoModulo(literalCaminho: Literal, simboloReferencia: SimboloInterface): Promise<ModuloDeclaracoes> {
        const caminhoTexto = String(literalCaminho.valor);
        const diretorioBaseAnterior = this.importador.diretorioBase;
        let resultadoImportacao: Awaited<ReturnType<ImportadorExtensao['importar']>>;
        try {
            resultadoImportacao = await this.importador.importar(
                caminhoTexto,
                literalCaminho.hashArquivo
            );
        } catch (erro: any) {
            this.importador.diretorioBase = diretorioBaseAnterior;
            if (erro instanceof PacoteNaoEncontradoErro) {
                throw erro;
            }
            // Sem símbolo, o erro não teria localização e não seria mostrado no editor.
            throw this.erro(simboloReferencia, erro?.message ?? String(erro));
        }

        // Havendo erros no lexador, levantamos um erro de avaliação sintática na
        // importação.
        if (resultadoImportacao.retornoLexador.erros.length > 0) {
            throw this.erro(
                simboloReferencia,
                `Erros encontrados ao importar o arquivo ${caminhoTexto
                }: ${resultadoImportacao.retornoLexador.erros.reduce(
                    (acumulado, proximo) =>
                        (acumulado += proximo.mensagem + "; "),
                    ""
                )}`
            );
        }

        const avaliadorSintaticoModulo = new AvaliadorSintaticoComImportacao(
            this.importador
        );
        const resultadoAvaliacaoSintaticaModulo =
            await avaliadorSintaticoModulo.analisar(
                resultadoImportacao.retornoLexador,
                resultadoImportacao.hashArquivo,
                this.arquivosImportados
            );

        this.arquivosImportados.push(caminhoTexto);

        const definicoesClasse =
            resultadoAvaliacaoSintaticaModulo.declaracoes.filter(
                (d) => d.constructor === Classe
            ) as Classe[];

        for (const declaracao of resultadoAvaliacaoSintaticaModulo.declaracoes) {
            (declaracao as any).caminhoArquivoDefinicao = resultadoImportacao.caminhoAbsoluto;
        }

        for (const definicaoClasse of definicoesClasse) {
            this.tiposDefinidosEmCodigo[definicaoClasse.simbolo.lexema] = definicaoClasse;
        }

        // Classes que o módulo importou (por exemplo, o tipo de uma propriedade de
        // uma classe importada) também precisam ser conhecidas para inferir membros.
        for (const [nome, declaracao] of Object.entries(avaliadorSintaticoModulo.tiposDefinidosEmCodigo)) {
            if (declaracao instanceof Classe && !(nome in this.tiposDefinidosEmCodigo)) {
                this.tiposDefinidosEmCodigo[nome] = declaracao;
            }
        }

        // Referências de funções registradas no avaliador sintático do módulo importado
        // precisam ser registradas também no avaliador sintático atual.
        for (const elementoPilha of avaliadorSintaticoModulo.pilhaEscopos.pilha) {
            for (const referenciaFuncao of Object.entries(elementoPilha.referenciasFuncoes)) {
                this.pilhaEscopos.registrarReferenciaFuncao(
                    referenciaFuncao[0],
                    referenciaFuncao[1]
                );

                const variavelCorrespondente = elementoPilha.elementosSintaticos[referenciaFuncao[0]];
                if (!variavelCorrespondente) {
                    throw this.erro(
                        simboloReferencia,
                        `Erro interno na importação do módulo '${literalCaminho.valor}': a função '${referenciaFuncao[0]}' não foi encontrada entre as variáveis do escopo.`
                    );
                }

                this.pilhaEscopos.definirInformacoesVariavel(
                    referenciaFuncao[0],
                    new InformacaoElementoSintatico(
                        referenciaFuncao[0],
                        variavelCorrespondente.tipo,
                        true,
                        []
                    )
                );
            }
        }

        this.importador.diretorioBase = diretorioBaseAnterior;

        return new ModuloDeclaracoes(
            simboloReferencia.linha,
            simboloReferencia.hashArquivo,
            resultadoAvaliacaoSintaticaModulo.declaracoes
        );
    }

    /**
     * Quando válida, devolve a resolução do módulo como construto. 
     * Normalmente usada na importação dinâmica, ou seja, `var algumaCoisa = importar('caminho')`.
     */
    protected override async construtoImportar(): Promise<any> {
        const simboloAbertura = this.consumir(
            tiposDeSimbolos.PARENTESE_ESQUERDO,
            "Esperado '(' após declaração."
        );
        const caminho = await this.expressao();
        this.consumir(
            tiposDeSimbolos.PARENTESE_DIREITO,
            "Esperado ')' após declaração."
        );

        // Chegando aqui sem erros, a importação é sintaticamente válida.
        const literalCaminho = caminho as Literal;
        if (!ehImportacaoArquivoDelegua(literalCaminho)) {
            return this.importarBibliotecaNode(literalCaminho);
        }

        return await this.logicaComumImportacaoModulo(literalCaminho, simboloAbertura);
    }

    protected localizarDeclaracaoPorNomeEmModulo(
        moduloDeclaracoes: ModuloDeclaracoes,
        nome: string,
        simboloReferencia:
            SimboloInterface
    ): [string, Declaracao] {
        for (const declaracao of moduloDeclaracoes.declaracoes) {
            switch (declaracao.constructor) {
                case Classe:
                    const declaracaoClasse = declaracao as Classe;
                    if (declaracaoClasse.simbolo.lexema === nome) {
                        return [declaracaoClasse.simbolo.lexema, declaracaoClasse];
                    }
                    break;
                case Comentario:
                    continue;
                case InterfaceDeclaracao:
                    const declaracaoInterface = declaracao as InterfaceDeclaracao;
                    if (declaracaoInterface.simbolo.lexema === nome) {
                        return [declaracaoInterface.simbolo.lexema, declaracaoInterface];
                    }
                    break;
                case Const:
                    const declaracaoConst = declaracao as Const;
                    if (declaracaoConst.simbolo.lexema === nome) {
                        return [declaracaoConst.tipo, declaracaoConst];
                    }
                    break;
                case FuncaoDeclaracao:
                    const declaracaoFuncao = declaracao as FuncaoDeclaracao;
                    if (declaracaoFuncao.simbolo.lexema === nome) {
                        return [declaracaoFuncao.tipo, declaracaoFuncao];
                    }
                    break;
                case Var:
                    const declaracaoVar = declaracao as Var;
                    if (declaracaoVar.simbolo.lexema === nome) {
                        return [declaracaoVar.tipo, declaracaoVar];
                    }
                    break;
                default:
                    console.warn(`Declaração de tipo desconhecido na importação estruturada: ${declaracao.constructor.name}.`);
                    break;
            }
        }

        throw this.erro(
            simboloReferencia,
            `O elemento '${nome}' não foi encontrado no módulo importado.`
        );
    }

    /**
     * Quando válida, devolve a resolução do módulo como declaração de constante. 
     * Normalmente usada na importação estruturada, ou seja, `importar tudo de 'caminho'`, 
     * ou então `importar { algo, outro } de 'caminho'`.
     * @returns 
     */
    override async declaracaoImportar(): Promise<any> {
        const declaracaoResolvida = await super.declaracaoImportar();
        try {
            return await this.resolverImportacao(declaracaoResolvida);
        } catch (erro: any) {
            // Uma importação que não pode ser resolvida não deve desalinhar a análise
            // do restante do arquivo: o erro é registrado e os nomes importados são
            // declarados com tipo `qualquer`, sem gerar erros em cascata.
            // Um nome sem pacote correspondente é tratado como biblioteca, sem erro.
            if (!(erro instanceof PacoteNaoEncontradoErro)) {
                this.erros.push(erro);
            }
            return this.declararImportacaoNaoResolvida(declaracaoResolvida);
        }
    }

    protected declararImportacaoNaoResolvida(declaracaoResolvida: any): Const[] {
        const literalCaminho = declaracaoResolvida.caminho as Literal;
        const simbolos: SimboloInterface[] = declaracaoResolvida.simboloTudo
            ? [declaracaoResolvida.simboloTudo]
            : declaracaoResolvida.elementosImportacao || [];

        return simbolos.map((simbolo) => {
            this.pilhaEscopos.definirInformacoesVariavel(
                simbolo.lexema,
                new InformacaoElementoSintatico(simbolo.lexema, 'qualquer')
            );
            return new Const(
                simbolo,
                new Literal(literalCaminho.hashArquivo, Number(literalCaminho.linha), null),
                'qualquer',
                false,
                []
            );
        });
    }

    protected async resolverImportacao(declaracaoResolvida: any): Promise<any> {

        const literalCaminho = declaracaoResolvida.caminho as Literal;
        if (declaracaoResolvida.simboloTudo !== null && declaracaoResolvida.simboloTudo !== undefined) {
            if (!ehImportacaoArquivoDelegua(literalCaminho)) {
                this.pilhaEscopos.definirInformacoesVariavel(
                    declaracaoResolvida.simboloTudo.lexema,
                    new InformacaoElementoSintatico(declaracaoResolvida.simboloTudo.lexema, 'módulo')
                );
                return new Const(
                    declaracaoResolvida.simboloTudo,
                    this.importarBibliotecaNode(literalCaminho),
                    'módulo',
                    true,
                    declaracaoResolvida.decoradores
                );
            }

            const moduloDeclaracoes = await this.logicaComumImportacaoModulo(literalCaminho, declaracaoResolvida.simboloTudo);
            this.pilhaEscopos.definirInformacoesVariavel(
                declaracaoResolvida.simboloTudo.lexema,
                new InformacaoElementoSintatico(declaracaoResolvida.simboloTudo.lexema, 'módulo')
            );

            return new Const(
                declaracaoResolvida.simboloTudo,
                moduloDeclaracoes,
                'módulo',
                true,
                declaracaoResolvida.decoradores
            );
        }

        if (declaracaoResolvida.elementosImportacao.length === 0) {
            throw this.erro(
                { hashArquivo: literalCaminho.hashArquivo, linha: literalCaminho.linha } as SimboloInterface,
                "Erro interno na importação estruturada: nenhum elemento para importar."
            );
        }

        // No caso da desestruturação de valores de módulo, criamos um nome provisório para o módulo
        // e uma declaração de constante para cada nome mencionado na desestruturação.
        const moduloDeclaracoes = await this.logicaComumImportacaoModulo(literalCaminho, declaracaoResolvida.elementosImportacao[0]);
        const constantesImportadas: Const[] = [];
        const nomeReservadoModulo = `${literalCaminho.hashArquivo}_${literalCaminho.linha}_modulo`;
        const simboloReservadoModulo = { lexema: nomeReservadoModulo, hashArquivo: literalCaminho.hashArquivo, linha: literalCaminho.linha } as SimboloInterface;
        constantesImportadas.push(
            new Const(
                simboloReservadoModulo,
                moduloDeclaracoes,
                'módulo',
                true,
                declaracaoResolvida.decoradores
            )
        );

        for (const simboloImportacao of declaracaoResolvida.elementosImportacao) {
            const declaracaoCorrespondente = this.localizarDeclaracaoPorNomeEmModulo(
                moduloDeclaracoes,
                simboloImportacao.lexema,
                simboloImportacao
            );

            this.tiposDefinidosEmCodigo[simboloImportacao.lexema] = declaracaoCorrespondente[1];
            // Interfaces importadas precisam estar visíveis para `classe X implementa Interface`.
            if (declaracaoCorrespondente[1] instanceof InterfaceDeclaracao) {
                this.interfacesDeclaradas[simboloImportacao.lexema] = declaracaoCorrespondente[1];
            }

            this.pilhaEscopos.definirInformacoesVariavel(
                simboloImportacao.lexema,
                new InformacaoElementoSintatico(simboloImportacao.lexema, declaracaoCorrespondente[0])
            );

            constantesImportadas.push(
                new Const(
                    simboloImportacao,
                    new AcessoMetodo(
                        simboloImportacao.hashArquivo,
                        new Variavel(
                            simboloImportacao.hashArquivo,
                            simboloReservadoModulo,
                            'módulo'
                        ),
                        simboloImportacao.lexema
                    ),
                    declaracaoCorrespondente[0],
                    true,
                    []
                )
            );
        }

        return constantesImportadas;
    }

    /**
     * No modo LAIR, a pilha de escopos não deve ser reinicializada a cada execução.
     * @returns Nada.
     */
    protected override inicializarPilhaEscopos(): void {
        if (this.modoLair && !this.pilhaEscopos.eVazio()) {
            return;
        }

        super.inicializarPilhaEscopos();

        if (this.contextoLiquidoHabilitado) {
            this.tiposDeFerramentasExternas = {
                ...this.tiposDeFerramentasExternas,
                liquido: {
                    lincones: 'módulo',
                    liquido: 'módulo',
                    requisicao: 'módulo',
                    resposta: 'módulo'
                }
            };

            this.pilhaEscopos.definirInformacoesVariavel('liquido', new InformacaoElementoSintatico('liquido', 'módulo'));
            this.pilhaEscopos.definirInformacoesVariavel('requisicao', new InformacaoElementoSintatico('requisicao', 'módulo'));
            this.pilhaEscopos.definirInformacoesVariavel('resposta', new InformacaoElementoSintatico('resposta', 'módulo'));
            this.pilhaEscopos.definirInformacoesVariavel('lincones', new InformacaoElementoSintatico('lincones', 'módulo'));
        }
    }

    /**
     * Pré-carrega classes marcadas com `@definicao` a partir de arquivos `.delegua`
     * fornecidos por bibliotecas instaladas. Isso permite que superclasses como
     * `Modelo` e `Migracao` sejam reconhecidas pelo avaliador sintático sem que o
     * desenvolvedor precise importá-las explicitamente no código.
     * @param caminhos Lista de caminhos absolutos para arquivos `.delegua` de definição.
     */
    async preCarregarDefinicoes(caminhos: string[]): Promise<void> {
        for (const caminho of caminhos) {
            try {
                const resultadoImportacao = await this.importador.importar(caminho, 0);
                if (resultadoImportacao.retornoLexador.erros.length > 0) {
                    continue;
                }

                const avaliadorModulo = new AvaliadorSintaticoComImportacao(this.importador);
                const resultadoAvaliacao = await avaliadorModulo.analisar(
                    resultadoImportacao.retornoLexador,
                    resultadoImportacao.hashArquivo,
                    this.arquivosImportados
                );

                for (const declaracao of resultadoAvaliacao.declaracoes) {
                    const simbolo = (declaracao as any).simbolo;
                    if (!simbolo?.lexema) {
                        continue;
                    }
                    (declaracao as any).caminhoArquivoDefinicao = caminho;
                    this.tiposDefinidosEmCodigo[simbolo.lexema] = declaracao;
                }
            } catch (erro: any) {
                // Erros ao pré-carregar definições não devem interromper a análise do arquivo atual.
                if (this.diagnosticos) {
                    const mensagem = erro?.message ?? String(erro);
                    const uri = vscode.Uri.file(caminho);
                    this.diagnosticos.set(uri, [
                        new vscode.Diagnostic(
                            new vscode.Range(0, 0, 0, 0),
                            mensagem,
                            vscode.DiagnosticSeverity.Warning
                        )
                    ]);
                }
            }
        }
    }

    override async analisar(
        retornoLexador: RetornoLexadorInterface<SimboloInterface>,
        hashArquivo: number,
        arquivosImportados?: string[]
    ): Promise<RetornoAvaliadorSintaticoInterface<Declaracao>> {
        this.arquivosImportados = arquivosImportados || [];
        const definicoesPreCarregadas = { ...this.tiposDefinidosEmCodigo };
        const resultado = await super.analisar(retornoLexador, hashArquivo);
        this.tiposDefinidosEmCodigo = { ...definicoesPreCarregadas, ...this.tiposDefinidosEmCodigo };
        return resultado;
    }
}
