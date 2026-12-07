import * as vscode from 'vscode';

import { ErroAvaliadorSintatico } from "@designliquido/delegua/avaliador-sintatico";
import { formatarDiagnosticosAvaliacaoSintatica as formatarDiagnosticosLsp } from '@designliquido/delegua-lsp/analise/diagnosticos';

import { converterDiagnosticosLsp, obterLinhasDocumento } from '../analise-codigo/diagnosticos';

/**
 * Formata os erros da avaliação sintática como diagnósticos do VSCode, com as
 * mesmas regras do pipeline de análise do LSP.
 * @param errosAvaliacaoSintatica Os erros do avaliador sintático.
 * @param documento O documento aberto no VSCode.
 * @param hashArquivo Hash do documento; erros de outros arquivos (por exemplo,
 *                    de módulos importados) são descartados.
 */
export function formatarDiagnosticosAvaliacaoSintatica(
    errosAvaliacaoSintatica: ErroAvaliadorSintatico[],
    documento: vscode.TextDocument,
    hashArquivo?: number
): vscode.Diagnostic[] {
    if (documento.lineCount === 0) {
        return [];
    }
    return converterDiagnosticosLsp(
        formatarDiagnosticosLsp(errosAvaliacaoSintatica, obterLinhasDocumento(documento), hashArquivo),
        documento
    );
}
