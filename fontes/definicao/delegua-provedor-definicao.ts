import * as vscode from 'vscode';
import { proverDefinicao, DocumentoLSPInterface } from '@designliquido/delegua-lsp';
import { Classe } from '@designliquido/delegua/declaracoes';
import { bibliotecaDoReceptor } from '@designliquido/delegua-lsp/capacidades/membros-modulos';

import { ambienteVscode } from '../ambiente/ambiente-vscode';
import { obterResultadoAnalise } from '../analise-codigo/garantia-analise';
import {
    categoriaPrimitivaDoTipo,
    encontrarDeclaracaoNome,
    resolverTipoReceptor,
    superClasseNaLinha,
} from '../analise-codigo/resolucao-tipos';
import { funcoesNativasDelegua } from '../bibliotecas/funcoes-nativas';
import { obterClasseNativa } from '../bibliotecas/classes-nativas';
import { localizarElementoNativo, localizarMembroBibliotecaNativo } from './documento-nativo';

const REGEX_PALAVRA = /[\wÀ-ÿ]/;

function documentoParaLsp(documento: vscode.TextDocument): DocumentoLSPInterface {
    return {
        uri: documento.uri.toString(),
        nomeArquivo: documento.fileName,
        texto: documento.getText(),
        linhas: documento.getText().split('\n'),
        versao: documento.version,
        languageId: documento.languageId,
    };
}

function obterPalavra(linhaTexto: string, coluna: number): { palavra: string; inicio: number } | undefined {
    if (!REGEX_PALAVRA.test(linhaTexto[coluna] ?? '')) {
        return undefined;
    }
    let inicio = coluna;
    while (inicio > 0 && REGEX_PALAVRA.test(linhaTexto[inicio - 1])) {
        inicio--;
    }
    let fim = coluna;
    while (fim < linhaTexto.length && REGEX_PALAVRA.test(linhaTexto[fim])) {
        fim++;
    }
    return { palavra: linhaTexto.slice(inicio, fim), inicio };
}

/** Localização da declaração de uma classe (ou de um de seus métodos), no documento ou em arquivo importado. */
function localizarEmClasse(
    classe: Classe,
    documento: vscode.TextDocument,
    nomeMetodo?: string
): vscode.Location | undefined {
    const simbolo: any = nomeMetodo
        ? classe.metodos.find((metodo) => metodo.simbolo.lexema === nomeMetodo)?.simbolo
        : classe.simbolo;
    if (!simbolo) {
        return undefined;
    }
    const caminho = (classe as any).caminhoArquivoDefinicao as string | undefined;
    const uri = caminho ? vscode.Uri.file(caminho) : documento.uri;
    const linha = Math.max(0, Number(simbolo.linha) - 1);
    // As colunas dos símbolos começam em 1.
    const coluna = Math.max(0, Number(simbolo.colunaInicio ?? 1) - 1);
    return new vscode.Location(uri, new vscode.Range(linha, coluna, linha, coluna + simbolo.lexema.length));
}

export class DeleguaProvedorDefinicao implements vscode.DefinitionProvider {
    async provideDefinition(
        documento: vscode.TextDocument,
        posicao: vscode.Position,
        _token: vscode.CancellationToken
    ): Promise<vscode.Location | undefined> {
        const resultado = await obterResultadoAnalise(documento);
        const linhaTexto = documento.lineAt(posicao.line).text;
        const intervalo = obterPalavra(linhaTexto, posicao.character);
        if (!intervalo) {
            return undefined;
        }
        const { palavra, inicio } = intervalo;
        const textoAntesPalavra = linhaTexto.substring(0, inicio);
        const linhaAtual = posicao.line + 1;
        const declaracoesDocumento: any[] = resultado?.avaliadorSintatico?.declaracoes || [];
        const todasDeclaracoes: any[] = [...(resultado?.declaracoesPreCarregadas || []), ...declaracoesDocumento];
        const ehMembro = textoAntesPalavra.trimEnd().endsWith('.');

        // Membros cujo receptor tem tipo conhecido: bibliotecas, primitivas e superclasses.
        if (ehMembro) {
            // `rede.membro`: documento gerado a partir das definições publicadas pela realização.
            const biblioteca = bibliotecaDoReceptor(resultado, textoAntesPalavra);
            if (biblioteca) {
                return localizarMembroBibliotecaNativo(biblioteca, palavra);
            }
            const tipoReceptor = resolverTipoReceptor(textoAntesPalavra, declaracoesDocumento, linhaAtual);
            const categoria = categoriaPrimitivaDoTipo(tipoReceptor);
            if (categoria) {
                return localizarElementoNativo(categoria, palavra);
            }
            if (/\bsuper\s*\.\s*$/.test(textoAntesPalavra) && tipoReceptor) {
                const classe = todasDeclaracoes.find((d) => d instanceof Classe && d.simbolo?.lexema === tipoReceptor);
                if (classe) {
                    return localizarEmClasse(classe, documento, palavra);
                }
                if (obterClasseNativa(tipoReceptor)) {
                    return localizarElementoNativo('classes', `${tipoReceptor}.${palavra}`);
                }
            }
        }

        // Variáveis locais e parâmetros, que o LSP não conhece, prevalecem sobre nomes globais.
        if (!ehMembro && palavra !== 'isto' && palavra !== 'super') {
            const declaracaoNome = encontrarDeclaracaoNome(declaracoesDocumento, palavra, linhaAtual);
            if (declaracaoNome?.simbolo) {
                const linha = Math.max(0, Number(declaracaoNome.simbolo.linha) - 1);
                const coluna = Math.max(0, Number(declaracaoNome.simbolo.colunaInicio ?? 1) - 1);
                return new vscode.Location(documento.uri, new vscode.Range(linha, coluna, linha, coluna + palavra.length));
            }
        }

        const localizacaoLsp = proverDefinicao(
            documentoParaLsp(documento),
            { line: posicao.line, character: posicao.character },
            ambienteVscode
        );
        if (localizacaoLsp) {
            // Inclui membros de módulos de arquivos e pacotes (`m.membro`).
            return new vscode.Location(
                vscode.Uri.parse(localizacaoLsp.uri),
                new vscode.Range(
                    localizacaoLsp.range.start.line,
                    localizacaoLsp.range.start.character,
                    localizacaoLsp.range.end.line,
                    localizacaoLsp.range.end.character
                )
            );
        }

        if (ehMembro) {
            return undefined;
        }

        if (palavra === 'super') {
            const nomeSuperClasse = superClasseNaLinha(declaracoesDocumento, linhaAtual);
            if (!nomeSuperClasse) {
                return undefined;
            }
            const classe = todasDeclaracoes.find((d) => d instanceof Classe && d.simbolo?.lexema === nomeSuperClasse);
            return classe
                ? localizarEmClasse(classe, documento)
                : localizarElementoNativo('classes', nomeSuperClasse);
        }

        if (obterClasseNativa(palavra)) {
            return localizarElementoNativo('classes', palavra);
        }

        // Funções nativas, desde que seguidas de `(` (e não, por exemplo, um tipo como `texto`).
        const textoDepoisPalavra = linhaTexto.substring(inicio + palavra.length);
        if (funcoesNativasDelegua.some((funcao) => funcao.nome === palavra) && /^\s*\(/.test(textoDepoisPalavra)) {
            return localizarElementoNativo('funcoes', palavra);
        }

        return undefined;
    }
}
