import * as vscode from 'vscode';

import { AnalisadorSemantico } from '@designliquido/delegua/analisador-semantico';
import { Lexador, LexadorPitugues } from '@designliquido/delegua/lexador';
import { AvaliadorSintaticoPitugues } from '@designliquido/delegua/avaliador-sintatico';
import { AnalisadorSemanticoPitugues } from '@designliquido/delegua/analisador-semantico/dialetos';
import { EXTENSOES_SUPORTADAS, executarAnalises as executarAnalisesLsp } from '@designliquido/delegua-lsp/analisador';
import type { DocumentoLSPInterface, OpcoesAnaliseInterface } from '@designliquido/delegua-lsp';

import { converterDiagnosticosLsp, obterLinhasDocumento } from './diagnosticos';
import { ambienteVscode } from '../ambiente/ambiente-vscode';
import { criarContextoImportacao, uriParaCaminho } from '@designliquido/delegua-lsp/analise/avaliador-sintatico-com-importacao';
import { AvaliadorSintaticoAnalise } from '../avaliacao-sintatica/avaliador-sintatico-analise';
import { AnalisadorSemanticoPituguesLiquido } from '../analise-semantica/analisador-semantico-pitugues-liquido';
import { AvaliadorSintaticoPituguesLiquido } from '../avaliacao-sintatica/avaliador-sintatico-pitugues-liquido';
import { descobrirDefinicoes } from '../descobridor-definicoes';
import { caminhosDefinicoesModulosConfigurados } from '../configuracao/definicoes-modulos';
import { ESQUEMA_DOCUMENTO_NATIVO } from '../definicao/documento-nativo';
import { verificarConfiguracaoLincones } from './verificar-lincones';
import { validarLmht } from './validar-lmht';
import { validarFoles } from './validar-foles';
import type { ContextoProjetoLiquido } from '../liquido/deteccao-projeto-liquido';
import {
    contextoLiquidoCorrespondeAExtensao,
    detectarProjetoLiquido,
} from '../liquido/deteccao-projeto-liquido';

export { criarClassesNativasDelegua } from '@designliquido/delegua-lsp/analisador';

/** Converte um documento do VSCode no formato do pipeline de análise do LSP. */
export function documentoParaDocumentoLsp(documento: vscode.TextDocument): DocumentoLSPInterface {
    return {
        uri: documento.uri.toString(),
        nomeArquivo: documento.fileName,
        texto: documento.getText(),
        linhas: obterLinhasDocumento(documento),
        versao: documento.version,
        languageId: documento.languageId,
    };
}

/**
 * Ponto de entrada de todas as análises, léxicas, sintáticas e semânticas, selecionando o dialeto pela extensão de arquivo.
 * Para os dialetos de programação, usa o pipeline de análise do LSP (`@designliquido/delegua-lsp`), com os avaliadores
 * próprios da extensão (importação de bibliotecas, contexto Líquido, definições pré-carregadas). Os diagnósticos são
 * reportados para o VSCode por meio do objeto `diagnosticos`.
 * @param {vscode.TextDocument} documento O documento aberto no VSCode.
 * @param {vscode.DiagnosticCollection} diagnosticos O objeto de diagnósticos, que instrui o VSCode
 *                                                   a mostrar os problemas atuais.
 */
export async function executarAnalises(
    documento: vscode.TextDocument,
    diagnosticos: vscode.DiagnosticCollection,
    detectorProjetoLiquido: typeof detectarProjetoLiquido = detectarProjetoLiquido
): Promise<void> {
    // Documentos de elementos nativos são descrições geradas, não código a analisar.
    if (documento.uri.scheme === ESQUEMA_DOCUMENTO_NATIVO) {
        return;
    }

    const extensaoArquivo = documento.languageId === 'delegua-testes'
        ? 'delegua'
        : documento.fileName.split('.').pop() ?? '';

    switch (documento.languageId === 'foles' || documento.languageId === 'lmht' || documento.languageId === 'lincones'
        ? documento.languageId
        : extensaoArquivo) {
        case "foles":
            diagnosticos.set(documento.uri, validarFoles(documento));
            return;

        case "lmht":
            diagnosticos.set(documento.uri, validarLmht(documento));
            return;

        case "lincones": {
            const { Lexador: LexadorLinConEs } = await import('@designliquido/lincones-js');
            const { AvaliadorSintatico: AvaliadorSintaticoLinConEs } = await import('@designliquido/lincones-js');

            const diagnosticosLocais: vscode.Diagnostic[] = [];
            const linhasLinConEs = documento.getText().split('\n');
            const lexadorLinConEs = new LexadorLinConEs();
            const resultadoLexadorLinConEs = lexadorLinConEs.mapear(linhasLinConEs);

            for (const erroLexador of resultadoLexadorLinConEs.erros || []) {
                const numeroLinha = Math.max(0, Number(erroLexador.linha) - 1);
                if (numeroLinha < documento.lineCount) {
                    diagnosticosLocais.push(new vscode.Diagnostic(
                        new vscode.Range(numeroLinha, 0, numeroLinha, documento.lineAt(numeroLinha).text.length),
                        String(erroLexador.mensagem),
                        vscode.DiagnosticSeverity.Error
                    ));
                }
            }

            const avaliadorSintaticoLinConEs = new AvaliadorSintaticoLinConEs();
            const resultadoAvaliadorLinConEs = avaliadorSintaticoLinConEs.analisar(resultadoLexadorLinConEs);

            if (resultadoAvaliadorLinConEs?.erros?.length) {
                for (const erro of resultadoAvaliadorLinConEs.erros) {
                    const numeroLinha = Math.max(0, Number(erro.simbolo?.linha) - 1);
                    if (numeroLinha < documento.lineCount) {
                        diagnosticosLocais.push(new vscode.Diagnostic(
                            new vscode.Range(numeroLinha, 0, numeroLinha, documento.lineAt(numeroLinha).text.length),
                            String(erro.message),
                            vscode.DiagnosticSeverity.Error
                        ));
                    }
                }
            }

            diagnosticos.set(documento.uri, diagnosticosLocais);
            return;
        }

        default:
            if (!EXTENSOES_SUPORTADAS.includes(extensaoArquivo)) {
                return;
            }
            break;
    }

    const chaveWorkspace =
        (vscode.workspace as any).getWorkspaceFolder?.(documento.uri)?.uri?.toString?.() || 'sem-workspace';
    let contextoProjetoLiquido: ContextoProjetoLiquido | undefined;

    const opcoes: OpcoesAnaliseInterface = {
        fabricas: {
            delegua: async (documentoLsp, ambiente) => {
                const lexador = new Lexador();
                // Mesmo avaliador de importações do LSP, com bibliotecas e contexto Líquido.
                const avaliadorComImportacao = new AvaliadorSintaticoAnalise(
                    {
                        ...criarContextoImportacao(ambiente ?? ambienteVscode),
                        caminhosDefinicoesModulos: caminhosDefinicoesModulosConfigurados(documento.uri),
                    },
                    (documentoLsp && uriParaCaminho(documentoLsp.uri)) ?? documento.fileName.replace(/\\/g, '/')
                );
                contextoProjetoLiquido = await detectorProjetoLiquido(documento.uri);
                const emContextoLiquido = contextoLiquidoCorrespondeAExtensao(contextoProjetoLiquido, 'delegua');
                avaliadorComImportacao.definirContextoLiquido(emContextoLiquido);
                avaliadorComImportacao.diagnosticos = diagnosticos;
                await avaliadorComImportacao.preCarregarDefinicoes(await descobrirDefinicoes(emContextoLiquido));

                if (emContextoLiquido) {
                    const aliasesContextoLiquido: Record<string, string> = {
                        Liquido: 'liquido',
                        Requisicao: 'requisicao',
                        Resposta: 'resposta',
                        Lincones: 'lincones',
                    };

                    for (const [nomePascal, nomeVariavel] of Object.entries(aliasesContextoLiquido)) {
                        const declaracaoClasse = avaliadorComImportacao.tiposDefinidosEmCodigo[nomePascal];
                        if (declaracaoClasse) {
                            avaliadorComImportacao.tiposDefinidosEmCodigo[nomeVariavel] = {
                                simbolo: { lexema: nomeVariavel, linha: (declaracaoClasse as any).simbolo?.linha ?? 1 },
                                caminhoArquivoDefinicao: (declaracaoClasse as any).caminhoArquivoDefinicao,
                            } as any;
                        }
                    }
                }

                return {
                    lexador,
                    avaliadorSintatico: avaliadorComImportacao,
                    analisadorSemantico: new AnalisadorSemantico(),
                };
            },
            pitugues: async () => {
                contextoProjetoLiquido = await detectorProjetoLiquido(documento.uri);
                const emContextoLiquido = contextoLiquidoCorrespondeAExtensao(contextoProjetoLiquido, extensaoArquivo);
                return {
                    lexador: new LexadorPitugues(),
                    avaliadorSintatico: emContextoLiquido
                        ? new AvaliadorSintaticoPituguesLiquido()
                        : new AvaliadorSintaticoPitugues(),
                    analisadorSemantico: emContextoLiquido
                        ? new AnalisadorSemanticoPituguesLiquido()
                        : new AnalisadorSemanticoPitugues(),
                };
            },
        },
        chaveDefinicoes: () => contextoProjetoLiquido
            ? `${contextoProjetoLiquido.raiz.toString()}::liquido::${contextoProjetoLiquido.arquetipo ?? 'sem-arquetipo'}::${contextoProjetoLiquido.linguagem ?? 'linguagem-invalida'}`
            : `${chaveWorkspace}::normal`,
    };

    let listaOcorrencias: vscode.Diagnostic[] = [];
    try {
        const diagnosticosLsp = await executarAnalisesLsp(
            documentoParaDocumentoLsp(documento),
            chaveWorkspace,
            ambienteVscode,
            opcoes
        );
        listaOcorrencias = converterDiagnosticosLsp(diagnosticosLsp, documento);
    } catch (erro: any) {
        console.error(`Erro ao executar análises para arquivo de extensão ${extensaoArquivo}`, erro);
    }

    const diagnosticosLincones = await verificarConfiguracaoLincones(documento);
    if (diagnosticosLincones.length > 0) {
        listaOcorrencias = listaOcorrencias.concat(diagnosticosLincones);
    }

    diagnosticos.set(documento.uri, listaOcorrencias);
}
