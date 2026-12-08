import * as vscode from 'vscode';

import { Classe, Const, FuncaoDeclaracao, InterfaceDeclaracao, ParaCada, Var } from '@designliquido/delegua/declaracoes';
import { Chamada, ComentarioComoConstruto } from '@designliquido/delegua/construtos';
import primitivasDicionario from '@designliquido/delegua/bibliotecas/primitivas-dicionario';
import primitivasNumero from '@designliquido/delegua/bibliotecas/primitivas-numero';
import primitivasTexto from '@designliquido/delegua/bibliotecas/primitivas-texto';
import primitivasVetor from '@designliquido/delegua/bibliotecas/primitivas-vetor';

import { obterDefinicoesPorContexto } from '@designliquido/delegua-lsp/analise/cache-definicoes';
import {
    bibliotecaPorNomeLocal,
    DescricaoMembroBibliotecaInterface,
    localizarMembroBiblioteca,
    localizarMembroModulo,
} from '@designliquido/delegua-lsp/capacidades/membros-modulos';
import type { ModuloBibliotecaInterface } from '@designliquido/delegua-lsp/definicoes-modulos/leitor';
import {
    descreverOrigemNativa,
    localizarMetodoEstrangeiro,
    origemNativaClasse,
    OrigemNativaInterface,
} from '@designliquido/delegua-lsp/capacidades/origem-nativa';
import { formatarPrimitivas, funcoesNativasDelegua } from '../bibliotecas';
import { obterClasseNativa } from '../bibliotecas/classes-nativas';
import { primitivasMetodosLiquido, objetosEmRotaLiquido, metodosRespostaLiquido, metodosLinCones } from '../bibliotecas/primitivas-liquido';
import { obterResultadoAnalise } from '../analise-codigo/garantia-analise';
import {
    CategoriaPrimitiva,
    categoriaPrimitivaDoTipo,
    desembrulharTipoFuncao,
    resolverTipoNome,
    resolverTipoReceptor,
    superClasseNaLinha,
} from '../analise-codigo/resolucao-tipos';
import { extrairTextoDocumentacao, formatarDocumentacaoDocumentario } from './formatador-documentacao';

const primitivasFormatadasPorCategoria: { [categoria in CategoriaPrimitiva]: ReturnType<typeof formatarPrimitivas> } = {
    dicionario: formatarPrimitivas(primitivasDicionario),
    numero: formatarPrimitivas(primitivasNumero),
    texto: formatarPrimitivas(primitivasTexto),
    vetor: formatarPrimitivas(primitivasVetor),
};

/**
 * Provedor de documentação para `hover` (ponteiro do _mouse_ por cima do elemento de código.)
 */
export class DeleguaProvedorDocumentacaoEmEditor
    implements vscode.HoverProvider
{
    async provideHover(
        documento: vscode.TextDocument,
        posicao: vscode.Position,
        _token: vscode.CancellationToken
    ): Promise<vscode.Hover | undefined> {
        const intervalo = documento.getWordRangeAtPosition(posicao);
        if (!intervalo) {
            return undefined;
        }
        const resultadoAnalise = await obterResultadoAnalise(documento);

        const eContextoLiquido = /[\\\/]rotas[\\\/]/i.test(documento.uri.fsPath);
        const palavra = documento.getText(intervalo);
        const linhaTexto = documento.lineAt(posicao).text;
        const textoAntesPalavra = linhaTexto.substring(0, intervalo.start.character);
        const linhaAtual = posicao.line + 1;
        const declaracoesDocumento: any[] = resultadoAnalise?.avaliadorSintatico?.declaracoes || [];
        const todasDeclaracoes = [
            ...(resultadoAnalise?.declaracoesPreCarregadas || []),
            ...declaracoesDocumento
        ];

        const declaracoesPertinentes = todasDeclaracoes.flatMap(declaracao => {
            if (declaracao instanceof Var) {
                const tipo = declaracao.inicializador instanceof Chamada
                    ? desembrulharTipoFuncao(declaracao.tipo)
                    : declaracao.tipo;
                return [{ nome: declaracao.simbolo.lexema, tipo }];
            }
            if (declaracao instanceof Const) {
                const tipo = declaracao.inicializador instanceof Chamada
                    ? desembrulharTipoFuncao(declaracao.tipo)
                    : declaracao.tipo;
                return [{ nome: declaracao.simbolo.lexema, tipo }];
            }
            if (declaracao instanceof FuncaoDeclaracao) {
                return [{ nome: declaracao.simbolo.lexema, tipo: declaracao.tipo }];
            }
            return [];
        });

        if (textoAntesPalavra.trimEnd().endsWith('.')) {
            const membroModulo = localizarMembroModulo(resultadoAnalise, textoAntesPalavra, palavra);
            if (membroModulo) {
                return await this.hoverMembroModulo(membroModulo);
            }
            const membroBiblioteca = localizarMembroBiblioteca(resultadoAnalise, textoAntesPalavra, palavra);
            if (membroBiblioteca) {
                return this.hoverMembroBiblioteca(membroBiblioteca.biblioteca, membroBiblioteca.membro);
            }
            const metodoEstrangeiro = localizarMetodoEstrangeiro(resultadoAnalise, textoAntesPalavra, palavra);
            if (metodoEstrangeiro) {
                return this.hoverMetodoEstrangeiro(metodoEstrangeiro.classe, metodoEstrangeiro.metodo, metodoEstrangeiro.origem);
            }
            const tipoReceptor = resolverTipoReceptor(textoAntesPalavra, declaracoesDocumento, linhaAtual);
            return this.hoverPropriedadeClasse(palavra, textoAntesPalavra, linhaAtual, todasDeclaracoes)
                ?? this.hoverMetodoDePrimitiva(palavra, tipoReceptor)
                ?? this.hoverMembroClasseNativa(palavra, tipoReceptor, todasDeclaracoes)
                ?? this.hoverMetodoDeObjetoLiquido(textoAntesPalavra, palavra, eContextoLiquido)
                ?? this.hoverFuncaoOuMetodoDocumentado(palavra, textoAntesPalavra, todasDeclaracoes, linhaAtual, declaracoesPertinentes, tipoReceptor);
        }

        return this.hoverSuper(palavra, declaracoesDocumento, linhaAtual)
            ?? this.hoverVariavelParaCada(palavra, linhaAtual, todasDeclaracoes)
            ?? this.hoverObjetoEmRotaLiquido(palavra, eContextoLiquido)
            ?? this.hoverParametroFuncao(palavra, linhaAtual, todasDeclaracoes)
            ?? this.hoverFuncaoNativa(palavra)
            ?? this.hoverFuncaoOuMetodoDocumentado(palavra, textoAntesPalavra, todasDeclaracoes, linhaAtual, declaracoesPertinentes)
            ?? this.hoverNomeBiblioteca(bibliotecaPorNomeLocal(resultadoAnalise, palavra), palavra)
            ?? this.hoverVariavelLocal(palavra, declaracoesDocumento, linhaAtual)
            ?? this.hoverVariavelOuConstante(palavra, declaracoesPertinentes)
            ?? await this.hoverClasseDocumentada(palavra, todasDeclaracoes, documento.getText())
            ?? this.hoverClasseNativa(palavra, todasDeclaracoes)
            ?? this.hoverInterfaceDocumentada(palavra, todasDeclaracoes, documento.getText());
    }

    /**
     * Membro de módulo de arquivo ou pacote (`m.membro`, com `m` vindo de
     * `importar tudo como m de "pacote"` ou de `var m = importar("pacote")`).
     */
    private async hoverMembroModulo(membro: any): Promise<vscode.Hover | undefined> {
        const nome: string = membro.simbolo.lexema;
        const caminho: string | undefined = membro.caminhoArquivoDefinicao;
        if (membro instanceof FuncaoDeclaracao) {
            return this.hoverFuncaoOuMetodoDocumentado(nome, '', [membro]);
        }
        if (membro instanceof Classe) {
            // Sem documentação na declaração, a classe a procura no arquivo do módulo.
            return await this.hoverClasseDocumentada(nome, [membro], '');
        }
        if (membro instanceof InterfaceDeclaracao) {
            const fonte = caminho ? await this.lerConteudoArquivo(caminho) : '';
            return this.hoverInterfaceDocumentada(nome, [membro], fonte) ?? this.hoverAssinatura(`(interface) ${nome}`);
        }
        const tipo = desembrulharTipoFuncao(membro.tipo || 'qualquer');
        const prefixo = membro instanceof Const ? '(constante)' : '(variável)';
        return this.hoverAssinatura(`${prefixo} ${nome}: ${tipo}`);
    }

    /** Membro de biblioteca com definições publicadas pelas realizações (`rede.membro`). */
    private hoverMembroBiblioteca(
        biblioteca: ModuloBibliotecaInterface,
        membro: DescricaoMembroBibliotecaInterface
    ): vscode.Hover {
        const prefixo = membro.tipo === 'classe' ? '' : `(${biblioteca.nome}) `;
        return this.hoverAssinatura(prefixo + membro.assinatura, membro.documentacao);
    }

    /**
     * Método de classe estrangeira (`Nativo.dobro`, `m.Nativo.dobro`): assinatura,
     * documentação e a função nativa que o realiza.
     */
    private hoverMetodoEstrangeiro(classe: Classe, metodo: FuncaoDeclaracao, origem: OrigemNativaInterface): vscode.Hover {
        const parametros = metodo.funcao.parametros
            .map((p: any) => `${p.nome.lexema}: ${p.tipoDado || 'qualquer'}`)
            .join(', ');
        const tipoRetorno = desembrulharTipoFuncao(metodo.tipo || 'qualquer');
        const doc = new vscode.MarkdownString();
        doc.appendCodeblock(`(${classe.simbolo.lexema}) ${metodo.simbolo.lexema}(${parametros}): ${tipoRetorno}`, 'delegua');
        if (metodo.documentacao) {
            const conteudo = metodo.documentacao as unknown as ComentarioComoConstruto;
            formatarDocumentacaoDocumentario(doc, extrairTextoDocumentacao(conteudo.conteudo));
        }
        return new vscode.Hover(this.acrescentarOrigemNativa(doc, origem));
    }

    /** Acrescenta à documentação a origem nativa de uma classe estrangeira ou de seu método. */
    private acrescentarOrigemNativa(doc: vscode.MarkdownString, origem: OrigemNativaInterface | undefined): vscode.MarkdownString {
        if (origem) {
            doc.appendMarkdown(`\n\n${descreverOrigemNativa(origem)}`);
        }
        return doc;
    }

    /** Nome local de uma biblioteca (`rede`, em `var rede = importar("rede")`). */
    private hoverNomeBiblioteca(biblioteca: ModuloBibliotecaInterface | undefined, palavra: string): vscode.Hover | undefined {
        if (!biblioteca) {
            return undefined;
        }
        return this.hoverAssinatura(
            `(módulo) ${palavra}: ${biblioteca.nome} (realização ${biblioteca.realizacao})`,
            biblioteca.definicao.documentacao
        );
    }

    private hoverAssinatura(assinatura: string, documentacao?: string): vscode.Hover {
        const doc = new vscode.MarkdownString();
        doc.appendCodeblock(assinatura, 'delegua');
        if (documentacao) {
            doc.appendMarkdown(documentacao);
        }
        return new vscode.Hover(doc);
    }

    /** `super`: referência à superclasse da classe em que está. */
    private hoverSuper(palavra: string, declaracoesDocumento: any[], linhaAtual: number): vscode.Hover | undefined {
        if (palavra !== 'super') {
            return undefined;
        }
        const nomeSuperClasse = superClasseNaLinha(declaracoesDocumento, linhaAtual);
        const doc = new vscode.MarkdownString();
        doc.appendCodeblock(nomeSuperClasse ? `(palavra reservada) super: ${nomeSuperClasse}` : '(palavra reservada) super', 'delegua');
        doc.appendMarkdown(
            'Referência à superclasse da classe atual, usada dentro de métodos para acessar ' +
            'membros herdados. `super.construtor(...)` chama o construtor da superclasse; ' +
            '`super.metodo(...)` chama a versão do método definida na superclasse.'
        );
        if (nomeSuperClasse) {
            doc.appendMarkdown(`\n\nNeste ponto, \`super\` se refere a \`${nomeSuperClasse}\`.`);
        }
        return new vscode.Hover(doc);
    }

    /** Classes nativas, como `Excecao` e `Objeto`, quando não há classe de mesmo nome no código. */
    private hoverClasseNativa(palavra: string, todasDeclaracoes: any[]): vscode.Hover | undefined {
        const classeNativa = obterClasseNativa(palavra);
        if (!classeNativa || todasDeclaracoes.some(d => d instanceof Classe && d.simbolo?.lexema === palavra)) {
            return undefined;
        }
        const membros = [
            ...classeNativa.propriedades.map(p => `    ${p.assinatura}`),
            ...classeNativa.metodos.map(m => `    ${m.assinatura}`),
        ];
        const doc = new vscode.MarkdownString();
        doc.appendCodeblock(
            membros.length ? `(classe nativa) ${palavra} {\n${membros.join('\n')}\n}` : `(classe nativa) ${palavra}`,
            'delegua'
        );
        if (classeNativa.descricao) {
            doc.appendMarkdown(classeNativa.descricao);
        }
        return new vscode.Hover(doc);
    }

    /** Membros de classes nativas, como `super.construtor` em uma classe que herda de `Excecao`. */
    private hoverMembroClasseNativa(
        palavra: string,
        tipoReceptor: string | undefined,
        todasDeclaracoes: any[]
    ): vscode.Hover | undefined {
        if (!tipoReceptor || todasDeclaracoes.some(d => d instanceof Classe && d.simbolo?.lexema === tipoReceptor)) {
            return undefined;
        }
        const classeNativa = obterClasseNativa(tipoReceptor);
        const membro = classeNativa && [...classeNativa.metodos, ...classeNativa.propriedades].find(m => m.nome === palavra);
        if (!membro) {
            return undefined;
        }
        const doc = new vscode.MarkdownString();
        doc.appendCodeblock(`(${tipoReceptor}) ${membro.assinatura}`, 'delegua');
        return new vscode.Hover(doc);
    }

    /** Variáveis e constantes locais da função ou método em que a posição está. */
    private hoverVariavelLocal(palavra: string, declaracoesDocumento: any[], linhaAtual: number): vscode.Hover | undefined {
        if (palavra === 'isto') {
            return undefined;
        }
        const tipo = resolverTipoNome(declaracoesDocumento, palavra, linhaAtual);
        if (!tipo || tipo === palavra) {
            return undefined;
        }
        const doc = new vscode.MarkdownString();
        doc.appendCodeblock(`${palavra}: ${tipo}`, 'delegua');
        return new vscode.Hover(doc);
    }

    private hoverPropriedadeClasse(
        palavra: string,
        textoAntesPalavra: string,
        linhaAtual: number,
        todasDeclaracoes: any[]
    ): vscode.Hover | undefined {
        if (!textoAntesPalavra.trimEnd().endsWith('isto.')) {
            return undefined;
        }

        const classesLocais = todasDeclaracoes.filter(
            d => d instanceof Classe && !(d as any).caminhoArquivoDefinicao
        ) as Classe[];

        const classesAnteriores = classesLocais.filter(c => Number(c.simbolo.linha) <= linhaAtual);
        if (!classesAnteriores.length) {
            return undefined;
        }

        const classeAtual = classesAnteriores.reduce((prev, curr) =>
            Number(curr.simbolo.linha) > Number(prev.simbolo.linha) ? curr : prev
        );

        const propriedade = classeAtual.propriedades.find(p => p.nome.lexema === palavra);
        if (!propriedade) {
            return undefined;
        }

        const tipo = propriedade.tipo || 'qualquer';
        const doc = new vscode.MarkdownString();
        doc.appendCodeblock(`(Propriedade de classe) ${palavra}: ${tipo}`, 'delegua');
        return new vscode.Hover(doc);
    }

    private elementoDeIteravel(tipoIteravel: string): string {
        if (tipoIteravel === 'texto') {
            return 'texto';
        }
        if (tipoIteravel.endsWith('[]')) {
            return tipoIteravel.slice(0, -2);
        }
        return 'qualquer';
    }

    private resolverTipoReceptor(
        nomeReceptor: string,
        linhaAtual: number,
        todasDeclaracoes: any[],
        declaracoesPertinentes: { nome: string; tipo: string }[]
    ): string | undefined {
        const declVar = declaracoesPertinentes.find(d => d.nome === nomeReceptor);
        if (declVar?.tipo && declVar.tipo !== 'qualquer') return declVar.tipo;

        const classesLocais = todasDeclaracoes.filter(
            d => d instanceof Classe && !(d as any).caminhoArquivoDefinicao
        ) as Classe[];
        const classesAnteriores = classesLocais.filter(c => Number(c.simbolo.linha) <= linhaAtual);
        if (!classesAnteriores.length) return undefined;
        const classeAtual = classesAnteriores.reduce((prev, curr) =>
            Number(curr.simbolo.linha) > Number(prev.simbolo.linha) ? curr : prev
        );
        const prop = classeAtual.propriedades.find((p: any) => p.nome.lexema === nomeReceptor);
        return prop?.tipo;
    }

    private formatarAssinaturaFuncao(declaracaoFuncao: FuncaoDeclaracao): vscode.Hover {
        const params = declaracaoFuncao.funcao.parametros
            .map((p: any) => `${p.nome.lexema}: ${p.tipoDado || 'qualquer'}`)
            .join(', ');
        const tipoRetorno = desembrulharTipoFuncao(declaracaoFuncao.tipo || 'qualquer');
        const doc = new vscode.MarkdownString();
        doc.appendCodeblock(`${declaracaoFuncao.simbolo.lexema}(${params}): ${tipoRetorno}`, 'delegua');
        return new vscode.Hover(doc);
    }

    private encontrarParaCadaComVariavel(declaracoes: any[], palavra: string): ParaCada | undefined {
        for (const decl of declaracoes) {
            if (decl instanceof ParaCada && (decl.variavelIteracao as any).simbolo?.lexema === palavra) {
                return decl;
            }
            const sub: any[] = (decl as any).corpo?.declaracoes
                ?? (decl as any).caminhoEntao?.declaracoes
                ?? (decl as any).caminhoSenao?.declaracoes
                ?? [];
            const encontrado = this.encontrarParaCadaComVariavel(sub, palavra);
            if (encontrado) {
                return encontrado;
            }
        }
        return undefined;
    }

    private hoverVariavelParaCada(
        palavra: string,
        linhaAtual: number,
        todasDeclaracoes: any[]
    ): vscode.Hover | undefined {
        const todasFuncoes: FuncaoDeclaracao[] = [];
        for (const d of todasDeclaracoes) {
            if (d instanceof FuncaoDeclaracao) {
                todasFuncoes.push(d);
            }
            if (d instanceof Classe) {
                todasFuncoes.push(...d.metodos);
            }
        }

        const funcoesAnteriores = todasFuncoes.filter(f => Number(f.simbolo.linha) <= linhaAtual);
        if (!funcoesAnteriores.length) {
            return undefined;
        }

        const funcaoAtual = funcoesAnteriores.reduce((prev, curr) =>
            Number(curr.simbolo.linha) > Number(prev.simbolo.linha) ? curr : prev
        );

        const corpoDeclaracoes: any[] = Array.isArray(funcaoAtual.funcao.corpo) ? funcaoAtual.funcao.corpo : [];
        const paraCada = this.encontrarParaCadaComVariavel(corpoDeclaracoes, palavra);
        if (!paraCada) {
            return undefined;
        }

        const tipoIteravel = (paraCada.vetorOuDicionario as any).tipo
            || funcaoAtual.funcao.parametros.find(
                p => p.nome.lexema === (paraCada.vetorOuDicionario as any).simbolo?.lexema
            )?.tipoDado
            || 'qualquer';

        const doc = new vscode.MarkdownString();
        doc.appendCodeblock(`(Variável de iteração) ${palavra}: ${this.elementoDeIteravel(tipoIteravel)}`, 'delegua');
        return new vscode.Hover(doc);
    }

    private hoverParametroFuncao(
        palavra: string,
        linhaAtual: number,
        todasDeclaracoes: any[]
    ): vscode.Hover | undefined {
        const todasFuncoes: FuncaoDeclaracao[] = [];

        for (const declaracao of todasDeclaracoes) {
            if (declaracao instanceof FuncaoDeclaracao) {
                todasFuncoes.push(declaracao);
            }
            if (declaracao instanceof Classe) {
                todasFuncoes.push(...declaracao.metodos);
            }
        }

        const funcoesAnteriores = todasFuncoes.filter(
            f => Number(f.simbolo.linha) <= linhaAtual
        );
        if (!funcoesAnteriores.length) {
            return undefined;
        }

        const funcaoAtual = funcoesAnteriores.reduce((prev, curr) =>
            Number(curr.simbolo.linha) > Number(prev.simbolo.linha) ? curr : prev
        );

        const parametro = funcaoAtual.funcao.parametros.find(
            p => p.nome.lexema === palavra
        );
        if (!parametro) {
            return undefined;
        }

        const tipo = parametro.tipoDado || 'qualquer';
        const doc = new vscode.MarkdownString();
        doc.appendCodeblock(`(Parâmetro) ${palavra}: ${tipo}`, 'delegua');
        return new vscode.Hover(doc);
    }

    private hoverMetodoDePrimitiva(palavra: string, tipoReceptor: string | undefined): vscode.Hover | undefined {
        const categoria = categoriaPrimitivaDoTipo(tipoReceptor);
        if (!categoria) {
            return undefined;
        }
        const metodo = primitivasFormatadasPorCategoria[categoria].find(m => m.nome === palavra);
        if (!metodo) {
            return undefined;
        }

        const doc = new vscode.MarkdownString(metodo.documentacao);
        if (metodo.exemploCodigo) {
            doc.appendCodeblock(metodo.exemploCodigo, 'delegua');
        }
        return new vscode.Hover(doc);
    }

    private hoverFuncaoNativa(palavra: string): vscode.Hover | undefined {
        const funcaoNativa = funcoesNativasDelegua.find(f => f.nome === palavra);
        if (!funcaoNativa) {
            return undefined;
        }

        const doc = new vscode.MarkdownString(funcaoNativa.documentacao);
        if (funcaoNativa.exemploCodigo) {
            doc.appendCodeblock(funcaoNativa.exemploCodigo, 'delegua');
        }
        return new vscode.Hover(doc);
    }

    private hoverVariavelOuConstante(
        palavra: string,
        declaracoesPertinentes: { nome: string; tipo: string }[]
    ): vscode.Hover | undefined {
        const declaracao = declaracoesPertinentes.find(d => d.nome === palavra);
        if (!declaracao || declaracao.nome === declaracao.tipo) {
            return undefined;
        }

        const doc = new vscode.MarkdownString();
        doc.appendCodeblock(`${declaracao.nome}: ${declaracao.tipo}`, 'delegua');
        return new vscode.Hover(doc);
    }

    private hoverFuncaoOuMetodoDocumentado(
        palavra: string,
        textoAntesPalavra: string,
        todasDeclaracoes: any[],
        linhaAtual?: number,
        declaracoesPertinentes?: { nome: string; tipo: string }[],
        tipoReceptorResolvido?: string
    ): vscode.Hover | undefined {
        const tiposEmCache = { ...obterDefinicoesPorContexto('normal'), ...obterDefinicoesPorContexto('liquido') };
        const declaracaoCache = tiposEmCache[palavra];
        if (declaracaoCache && !todasDeclaracoes.includes(declaracaoCache)) {
            todasDeclaracoes.push(declaracaoCache);
        }

        let declaracaoFuncao: FuncaoDeclaracao | undefined;

        const correspondenciaReceptor = textoAntesPalavra.trimEnd().match(/(\w+)\.$/);
        if (correspondenciaReceptor) {
            const nomeReceptor = correspondenciaReceptor[1];
            const classeReceptor = (todasDeclaracoes.find(
                d => d instanceof Classe &&
                    (d as Classe).simbolo.lexema.toLowerCase() === nomeReceptor.toLowerCase()
            ) ?? Object.values(tiposEmCache).find(
                d => d instanceof Classe &&
                    (d as Classe).simbolo.lexema.toLowerCase() === nomeReceptor.toLowerCase()
            )) as Classe | undefined;
            if (classeReceptor) {
                declaracaoFuncao = classeReceptor.metodos.find(
                    (m: FuncaoDeclaracao) => m.simbolo.lexema === palavra
                );
            }

            if (!declaracaoFuncao && (tipoReceptorResolvido || (nomeReceptor !== 'isto' && linhaAtual !== undefined && declaracoesPertinentes))) {
                const tipo = tipoReceptorResolvido
                    ?? this.resolverTipoReceptor(nomeReceptor, linhaAtual!, todasDeclaracoes, declaracoesPertinentes!);
                if (tipo) {
                    const todasComCache = [...todasDeclaracoes, ...Object.values(tiposEmCache)];
                    const classeTipo = todasComCache.find(
                        d => d instanceof Classe && (d as Classe).simbolo.lexema === tipo
                    ) as Classe | undefined;
                    if (classeTipo) {
                        declaracaoFuncao = classeTipo.metodos.find(
                            (m: FuncaoDeclaracao) => m.simbolo.lexema === palavra
                        );
                    }
                }
            }
        }

        if (!declaracaoFuncao) {
            declaracaoFuncao = todasDeclaracoes.find(
                d => d instanceof FuncaoDeclaracao && d.simbolo.lexema === palavra
            ) as FuncaoDeclaracao | undefined;
        }

        if (!declaracaoFuncao) {
            for (const declaracao of todasDeclaracoes) {
                if (declaracao instanceof Classe) {
                    const metodo = declaracao.metodos.find((m: FuncaoDeclaracao) => m.simbolo.lexema === palavra);
                    if (metodo) {
                        declaracaoFuncao = metodo;
                        break;
                    }
                }
            }
        }

        if (!declaracaoFuncao) {
            return undefined;
        }

        if (!declaracaoFuncao.documentacao) {
            return this.formatarAssinaturaFuncao(declaracaoFuncao);
        }

        const conteudo = declaracaoFuncao.documentacao as ComentarioComoConstruto;
        const doc = new vscode.MarkdownString();
        return new vscode.Hover(
            formatarDocumentacaoDocumentario(doc, extrairTextoDocumentacao(conteudo.conteudo))
        );
    }

    private async hoverClasseDocumentada(
        palavra: string,
        todasDeclaracoes: any[],
        codigoFonte: string
    ): Promise<vscode.Hover | undefined> {
        const tiposEmCache = { ...obterDefinicoesPorContexto('normal'), ...obterDefinicoesPorContexto('liquido') };
        const declaracaoCache = tiposEmCache[palavra];
        if (declaracaoCache && !todasDeclaracoes.includes(declaracaoCache)) {
            todasDeclaracoes.push(declaracaoCache);
        }

        const declaracaoClasse = todasDeclaracoes.find(
            d => d instanceof Classe && (
                (d as Classe).simbolo.lexema === palavra ||
                (d as Classe).simbolo.lexema.toLowerCase() === palavra.toLowerCase()
            )
        ) as Classe | undefined;
        if (!declaracaoClasse) {
            return undefined;
        }

        const prefixo = declaracaoClasse.estrangeira
            ? '(classe estrangeira)'
            : (declaracaoClasse as any).abstrata ? '(classe abstrata)' : '(classe)';
        const origem = origemNativaClasse(declaracaoClasse);
        let assinatura = `${prefixo} ${declaracaoClasse.simbolo.lexema}`;

        if (declaracaoClasse.superClasses?.length) {
            const nomes = declaracaoClasse.superClasses.map((sc: any) => sc.simbolo.lexema).join(', ');
            assinatura += ` herda ${nomes}`;
        }
        if (declaracaoClasse.mesclas?.length) {
            const nomes = declaracaoClasse.mesclas.map((m: any) => m.simbolo.lexema).join(', ');
            assinatura += ` mescla ${nomes}`;
        }
        if (declaracaoClasse.implementa?.length) {
            const nomes = declaracaoClasse.implementa.map((i: any) => i.lexema).join(', ');
            assinatura += ` implementa ${nomes}`;
        }

        const doc = new vscode.MarkdownString();
        doc.appendCodeblock(assinatura, 'delegua');

        if (declaracaoClasse.documentacao) {
            const conteudoComentario = declaracaoClasse.documentacao as unknown as ComentarioComoConstruto;
            formatarDocumentacaoDocumentario(doc, extrairTextoDocumentacao(conteudoComentario.conteudo));
            return new vscode.Hover(this.acrescentarOrigemNativa(doc, origem));
        }

        const caminhoImportado = (declaracaoClasse as any).caminhoArquivoDefinicao as string | undefined;
        const fonteParaPesquisar = caminhoImportado
            ? await this.lerConteudoArquivo(caminhoImportado)
            : codigoFonte;

        const regexDocClasse = /\/\*\*([\s\S]*?)\*\/\s*(?:abstrat[ao]\s+)?classe\s+/g;
        let correspondencia: RegExpExecArray | null;
        while ((correspondencia = regexDocClasse.exec(fonteParaPesquisar)) !== null) {
            const posicaoAposComentario = correspondencia.index + correspondencia[0].length;
            const nomeClasse = fonteParaPesquisar.slice(posicaoAposComentario).match(/^[\wÀ-úÇç]+/)?.[0];
            if (nomeClasse === palavra) {
                const conteudo = correspondencia[1]
                    .split('\n')
                    .map(l => l.replace(/^\s*\*\s?/, ''))
                    .join('\n')
                    .trim();
                formatarDocumentacaoDocumentario(doc, conteudo);
                break;
            }
        }

        return new vscode.Hover(this.acrescentarOrigemNativa(doc, origem));
    }

    private async lerConteudoArquivo(caminho: string): Promise<string> {
        try {
            const buffer = await vscode.workspace.fs.readFile(vscode.Uri.file(caminho));
            return Buffer.from(buffer).toString('utf8');
        } catch {
            return '';
        }
    }

    private hoverMetodoDeObjetoLiquido(
        textoAntesPalavra: string,
        palavra: string,
        eContextoLiquido: boolean
    ): vscode.Hover | undefined {
        if (!eContextoLiquido) {
            return undefined;
        }
        // Strip argument lists so chains like `resposta.enviar("...").` become `resposta.enviar().`
        const textoSemArgs = textoAntesPalavra.replace(/\(.*?\)/g, '()');
        const correspondencia = textoSemArgs.trimEnd().match(/\b(\w+)(?:\.\w+\(\))*\.$/);
        if (!correspondencia) {
            return undefined;
        }
        const objeto = correspondencia[1];
        const mapaMetodosObjetos: Record<string, typeof primitivasMetodosLiquido> = {
            liquido: primitivasMetodosLiquido,
            resposta: metodosRespostaLiquido,
            lincones: metodosLinCones,
        };
        const listaMetodos = mapaMetodosObjetos[objeto];
        if (!listaMetodos) {
            return undefined;
        }
        const metodo = listaMetodos.find(m => m.nome === palavra);
        if (!metodo) {
            return undefined;
        }
        const doc = new vscode.MarkdownString(metodo.documentacao);
        if (metodo.exemploCodigo) {
            doc.appendCodeblock(metodo.exemploCodigo, 'delegua');
        }
        return new vscode.Hover(doc);
    }

    private hoverObjetoEmRotaLiquido(
        palavra: string,
        eContextoLiquido: boolean
    ): vscode.Hover | undefined {
        if (!eContextoLiquido) {
            return undefined;
        }
        if (palavra === 'liquido') {
            const doc = new vscode.MarkdownString(
                '# Objeto `liquido`\n\nFramework para criação de APIs REST em Delégua.\n\n'
            );
            doc.appendCodeblock(
                'liquido.rotaGet(requisicao, resposta) { ... }\nliquido.rotaPost(requisicao, resposta) { ... }',
                'delegua'
            );
            return new vscode.Hover(doc);
        }
        const objeto = objetosEmRotaLiquido.find(o => o.nome === palavra);
        if (!objeto) {
            return undefined;
        }
        const doc = new vscode.MarkdownString(objeto.documentacao);
        if (objeto.exemploCodigo) {
            doc.appendCodeblock(objeto.exemploCodigo, 'delegua');
        }
        return new vscode.Hover(doc);
    }

    private hoverInterfaceDocumentada(
        palavra: string,
        todasDeclaracoes: any[],
        codigoFonte: string
    ): vscode.Hover | undefined {
        const existe = todasDeclaracoes.some(
            d => d instanceof InterfaceDeclaracao && (d as InterfaceDeclaracao).simbolo.lexema === palavra
        );
        if (!existe) {
            return undefined;
        }

        const regexDocInterface = /\/\*\*([\s\S]*?)\*\/\s*interface\s+/g;
        let correspondencia: RegExpExecArray | null;
        while ((correspondencia = regexDocInterface.exec(codigoFonte)) !== null) {
            const posicaoAposComentario = correspondencia.index + correspondencia[0].length;
            const nomeInterface = codigoFonte.slice(posicaoAposComentario).match(/^[\wÀ-úÇç]+/)?.[0];
            if (nomeInterface === palavra) {
                const conteudo = correspondencia[1]
                    .split('\n')
                    .map(l => l.replace(/^\s*\*\s?/, ''))
                    .join('\n')
                    .trim();
                return new vscode.Hover(
                    formatarDocumentacaoDocumentario(new vscode.MarkdownString(), conteudo)
                );
            }
        }

        return undefined;
    }
}
