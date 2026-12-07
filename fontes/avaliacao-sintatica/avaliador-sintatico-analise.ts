import * as vscode from "vscode";
import {
    Chamada,
    ConstrutoInterface,
    Declaracao,
    Lexador,
    Literal,
    RetornoAvaliadorSintaticoInterface,
    RetornoLexadorInterface,
    SimboloInterface,
} from "@designliquido/delegua";
import { Const, FuncaoDeclaracao, Importar, Var } from "@designliquido/delegua/declaracoes";
import { InformacaoElementoSintatico } from "@designliquido/delegua/informacao-elemento-sintatico";
import tiposDeSimbolos from "@designliquido/delegua/tipos-de-simbolos/delegua";
import {
    AvaliadorSintaticoComImportacao as AvaliadorSintaticoComImportacaoLsp,
    ContextoImportacaoInterface,
    ehCaminhoRelativo,
} from "@designliquido/delegua-lsp/analise/avaliador-sintatico-com-importacao";

import { ImportarBiblioteca } from "../construtos";
import { ClasseDeModulo } from "../interpretador/estruturas";
import {
    AlvoTipagemBibliotecasInterface,
    registrarBibliotecaDelegua,
    tiparChamadaDeModulo,
} from "./tipagem-bibliotecas";

/**
 * Avaliador sintático usado na análise de código (diagnósticos) de Delégua.
 *
 * Resolve importações de arquivos e de pacotes com o mesmo avaliador do
 * servidor LSP (`@designliquido/delegua-lsp`), para que a extensão e o LSP
 * produzam os mesmos diagnósticos, e acrescenta o que só a extensão conhece:
 * - tipos de bibliotecas Delégua instaladas (`importar("json")`);
 * - o contexto de projetos Líquido;
 * - definições pré-carregadas de bibliotecas (classes marcadas com `@definicao`).
 *
 * A execução (depurador) usa `AvaliadorSintaticoComImportacao`, que produz as
 * estruturas que o interpretador da extensão executa.
 */
export class AvaliadorSintaticoAnalise
    extends AvaliadorSintaticoComImportacaoLsp
    implements AlvoTipagemBibliotecasInterface {
    tiposDefinidosPorBibliotecas: { [nomeTipo: string]: ClasseDeModulo } = {};
    contextoLiquidoHabilitado = false;
    diagnosticos?: vscode.DiagnosticCollection;
    protected definicoesPreCarregadas: { [nome: string]: Declaracao } = {};
    /**
     * Funções, variáveis e constantes importadas de outros arquivos. Não são tipos:
     * só entram em `tiposDefinidosEmCodigo` depois da análise, para que a
     * documentação e a definição as encontrem sem alterar a avaliação sintática.
     */
    protected declaracoesImportadas: { [nome: string]: Declaracao } = {};

    constructor(contexto: ContextoImportacaoInterface, caminhoArquivo: string | undefined) {
        super(contexto, caminhoArquivo);
    }

    definirContextoLiquido(habilitado: boolean): void {
        this.contextoLiquidoHabilitado = habilitado;
    }

    protected override registrarNomeImportado(simbolo: SimboloInterface, declaracao: Declaracao): void {
        super.registrarNomeImportado(simbolo, declaracao);
        if (declaracao instanceof FuncaoDeclaracao || declaracao instanceof Var || declaracao instanceof Const) {
            this.declaracoesImportadas[simbolo.lexema] = declaracao;
        }
    }

    protected override criarAvaliadorModulo(caminhoAbsoluto: string): AvaliadorSintaticoComImportacaoLsp {
        return new AvaliadorSintaticoAnalise(this.contexto, caminhoAbsoluto);
    }

    protected override aoImportarBiblioteca(importar: Importar, caminhoTexto: string): void {
        if (!registrarBibliotecaDelegua(this, caminhoTexto)) {
            return;
        }
        // `importar tudo como j de "json"`: as chamadas são tipadas pelo nome usado no código.
        const nomeLocal = importar.simboloTudo?.lexema;
        if (nomeLocal && nomeLocal !== caminhoTexto) {
            this.primitivasConhecidas[nomeLocal] = this.primitivasConhecidas[caminhoTexto];
        }
    }

    /**
     * `var json = importar("json")`: bibliotecas recebem seus tipos; arquivos
     * seguem o comportamento do núcleo.
     */
    protected override async construtoImportar(): Promise<any> {
        const inicio = this.atual;
        this.consumir(tiposDeSimbolos.PARENTESE_ESQUERDO, "Esperado '(' após declaração.");
        const caminho = await this.expressao();
        this.consumir(tiposDeSimbolos.PARENTESE_DIREITO, "Esperado ')' após declaração.");

        const literalCaminho = caminho as Literal;
        const caminhoTexto = String(literalCaminho?.valor ?? '');
        if (literalCaminho instanceof Literal && !ehCaminhoRelativo(caminhoTexto) && !caminhoTexto.endsWith('.delegua')) {
            registrarBibliotecaDelegua(this, caminhoTexto);
            return new ImportarBiblioteca(literalCaminho.hashArquivo, literalCaminho.linha, caminhoTexto);
        }

        this.atual = inicio;
        return await super.construtoImportar();
    }

    override async finalizarChamada(entidadeChamada: ConstrutoInterface, tipoPrimitiva?: string | undefined): Promise<Chamada> {
        const chamada = await super.finalizarChamada(entidadeChamada, tipoPrimitiva);
        tiparChamadaDeModulo(this, chamada);
        return chamada;
    }

    /**
     * Pré-carrega classes marcadas com `@definicao` a partir de arquivos `.delegua`
     * fornecidos por bibliotecas instaladas, para que superclasses como `Modelo` e
     * `Migracao` sejam reconhecidas sem que o desenvolvedor precise importá-las.
     * @param caminhos Caminhos absolutos dos arquivos `.delegua` de definição.
     */
    async preCarregarDefinicoes(caminhos: string[]): Promise<void> {
        for (const caminho of caminhos) {
            try {
                const texto = await this.contexto.ambiente.sistemaArquivos.lerArquivoTexto(caminho);
                if (texto === undefined) {
                    continue;
                }
                const lexador = new Lexador();
                const retornoLexador = lexador.mapear(texto.split('\n').map((linha) => linha + '\0'), 0);
                if (retornoLexador.erros.length > 0) {
                    continue;
                }

                const avaliadorModulo = new AvaliadorSintaticoAnalise(this.contexto, caminho);
                const resultado = await avaliadorModulo.analisar(retornoLexador, 0);
                for (const declaracao of resultado.declaracoes) {
                    const simbolo = (declaracao as any).simbolo;
                    if (!simbolo?.lexema) {
                        continue;
                    }
                    (declaracao as any).caminhoArquivoDefinicao = caminho;
                    this.definicoesPreCarregadas[simbolo.lexema] = declaracao;
                }
            } catch (erro: any) {
                // Erros ao pré-carregar definições não devem interromper a análise do arquivo atual.
                this.diagnosticos?.set(vscode.Uri.file(caminho), [
                    new vscode.Diagnostic(
                        new vscode.Range(0, 0, 0, 0),
                        erro?.message ?? String(erro),
                        vscode.DiagnosticSeverity.Warning
                    ),
                ]);
            }
        }
        Object.assign(this.tiposDefinidosEmCodigo, this.definicoesPreCarregadas);
    }

    protected override inicializarPilhaEscopos(): void {
        super.inicializarPilhaEscopos();
        // O núcleo reinicia os tipos a cada análise: as definições pré-carregadas
        // voltam a valer antes do código do arquivo.
        Object.assign(this.tiposDefinidosEmCodigo, this.definicoesPreCarregadas);

        if (!this.contextoLiquidoHabilitado) {
            return;
        }

        this.tiposDeFerramentasExternas = {
            ...this.tiposDeFerramentasExternas,
            liquido: {
                lincones: 'módulo',
                liquido: 'módulo',
                requisicao: 'módulo',
                resposta: 'módulo'
            }
        };

        for (const nome of ['liquido', 'requisicao', 'resposta', 'lincones']) {
            this.pilhaEscopos.definirInformacoesVariavel(nome, new InformacaoElementoSintatico(nome, 'módulo'));
        }
    }

    override async analisar(
        retornoLexador: RetornoLexadorInterface<SimboloInterface>,
        hashArquivo: number
    ): Promise<RetornoAvaliadorSintaticoInterface<Declaracao>> {
        // Inclui o que quem chama registrou antes da análise (por exemplo, os
        // aliases do contexto Líquido), que o núcleo apagaria ao reiniciar os tipos.
        this.definicoesPreCarregadas = { ...this.definicoesPreCarregadas, ...this.tiposDefinidosEmCodigo };
        this.declaracoesImportadas = {};
        const resultado = await super.analisar(retornoLexador, hashArquivo);
        // Declarações do arquivo prevalecem sobre as pré-carregadas de mesmo nome,
        // e tipos prevalecem sobre funções, variáveis e constantes importadas.
        this.tiposDefinidosEmCodigo = {
            ...this.declaracoesImportadas,
            ...this.definicoesPreCarregadas,
            ...this.tiposDefinidosEmCodigo,
        };
        return resultado;
    }
}
