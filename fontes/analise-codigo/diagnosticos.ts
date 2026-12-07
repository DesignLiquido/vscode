import * as vscode from 'vscode';

import type { Diagnostic as DiagnosticoLsp } from 'vscode-languageserver-types';

/*
 * Adaptador entre os diagnósticos do pipeline de análise de
 * `@designliquido/delegua-lsp` e os tipos do VSCode. Toda a lógica de
 * formatação e filtragem fica no LSP; aqui só há conversão de tipos.
 */

// Valores do protocolo LSP (`DiagnosticSeverity`, `DiagnosticTag`).
const SEVERIDADE_LSP_ERRO = 1;
const SEVERIDADE_LSP_AVISO = 2;
const SEVERIDADE_LSP_INFORMACAO = 3;
const SEVERIDADE_LSP_DICA = 4;
const ETIQUETA_LSP_DESNECESSARIO = 1;
const ETIQUETA_LSP_OBSOLETO = 2;

function converterSeveridade(severidade: number | undefined): vscode.DiagnosticSeverity {
    switch (severidade) {
        case SEVERIDADE_LSP_ERRO: return vscode.DiagnosticSeverity.Error;
        case SEVERIDADE_LSP_INFORMACAO: return vscode.DiagnosticSeverity.Information;
        case SEVERIDADE_LSP_DICA: return vscode.DiagnosticSeverity.Hint;
        case SEVERIDADE_LSP_AVISO:
        default:
            return vscode.DiagnosticSeverity.Warning;
    }
}

function converterEtiquetas(etiquetas: number[] | undefined): vscode.DiagnosticTag[] | undefined {
    // Ambientes de teste podem não definir `vscode.DiagnosticTag`.
    const DiagnosticTag = (vscode as any).DiagnosticTag;
    if (!etiquetas?.length || !DiagnosticTag) {
        return undefined;
    }
    const convertidas = etiquetas
        .map((etiqueta) => {
            switch (etiqueta) {
                case ETIQUETA_LSP_DESNECESSARIO: return DiagnosticTag.Unnecessary;
                case ETIQUETA_LSP_OBSOLETO: return DiagnosticTag.Deprecated;
                default: return undefined;
            }
        })
        .filter((etiqueta) => etiqueta !== undefined);
    return convertidas.length ? convertidas : undefined;
}

/**
 * Converte um diagnóstico LSP em diagnóstico do VSCode. Linhas além do fim do
 * documento são limitadas à última linha.
 */
export function converterDiagnosticoLsp(diagnostico: DiagnosticoLsp, documento?: vscode.TextDocument): vscode.Diagnostic {
    const ultimaLinha = documento && documento.lineCount > 0 ? documento.lineCount - 1 : Number.POSITIVE_INFINITY;
    const { start, end } = diagnostico.range;
    const intervalo = new vscode.Range(
        Math.min(start.line, ultimaLinha),
        start.character,
        Math.min(end.line, ultimaLinha),
        end.character
    );
    const convertido = new vscode.Diagnostic(intervalo, diagnostico.message, converterSeveridade(diagnostico.severity));
    if (diagnostico.source) {
        convertido.source = diagnostico.source;
    }
    if (diagnostico.code !== undefined) {
        convertido.code = diagnostico.code;
    }
    const etiquetas = converterEtiquetas(diagnostico.tags as number[] | undefined);
    if (etiquetas) {
        convertido.tags = etiquetas;
    }
    return convertido;
}

export function converterDiagnosticosLsp(diagnosticos: DiagnosticoLsp[], documento?: vscode.TextDocument): vscode.Diagnostic[] {
    return diagnosticos.map((diagnostico) => converterDiagnosticoLsp(diagnostico, documento));
}

/** Linhas do documento, como o pipeline de análise do LSP as espera. */
export function obterLinhasDocumento(documento: vscode.TextDocument): string[] {
    if (typeof documento.getText === 'function') {
        const texto = documento.getText();
        if (typeof texto === 'string') {
            return texto.split('\n');
        }
    }
    const linhas: string[] = [];
    for (let i = 0; i < (documento.lineCount ?? 0); i++) {
        linhas.push(documento.lineAt(i).text);
    }
    return linhas;
}
