import * as vscode from 'vscode';

import { expirarTudo } from '@designliquido/delegua-lsp/analise/cache-analise';
import { limparCacheDefinicoesModulos } from '@designliquido/delegua-lsp/definicoes-modulos/leitor';

/** Seção da configuração com os arquivos `definicoes-modulos.json` de cada realização. */
export const SECAO_DEFINICOES_MODULOS = 'delegua.definicoesModulos';

function ehCaminhoAbsoluto(caminho: string): boolean {
    return /^([a-zA-Z]:)?[\\/]/.test(caminho);
}

/**
 * Resolve um caminho configurado: `${workspaceFolder}` e caminhos relativos partem da pasta
 * de trabalho do documento (ou da primeira pasta aberta).
 */
function resolverCaminhoConfigurado(caminho: string, pasta: vscode.WorkspaceFolder | undefined): string | undefined {
    let resolvido = caminho.trim();
    if (resolvido.includes('${workspaceFolder}')) {
        if (!pasta) {
            return undefined;
        }
        resolvido = resolvido.split('${workspaceFolder}').join(pasta.uri.fsPath);
    }
    if (!ehCaminhoAbsoluto(resolvido)) {
        if (!pasta) {
            return undefined;
        }
        resolvido = vscode.Uri.joinPath(pasta.uri, ...resolvido.split(/[\\/]/).filter(Boolean)).fsPath;
    }
    return resolvido.replace(/\\/g, '/');
}

/**
 * Arquivos `definicoes-modulos.json` configurados para o documento, por realização
 * (`delegua.definicoesModulos.caminhos`), já resolvidos para caminhos absolutos.
 * @returns `undefined` quando não há nenhum configurado.
 */
export function caminhosDefinicoesModulosConfigurados(uriDocumento: vscode.Uri): { [realizacao: string]: string } | undefined {
    const configurados = vscode.workspace
        .getConfiguration(SECAO_DEFINICOES_MODULOS, uriDocumento)
        ?.get<{ [realizacao: string]: unknown }>('caminhos');
    if (!configurados || typeof configurados !== 'object') {
        return undefined;
    }
    const pasta = vscode.workspace.getWorkspaceFolder?.(uriDocumento) ?? vscode.workspace.workspaceFolders?.[0];
    const caminhos: { [realizacao: string]: string } = {};
    for (const [realizacao, caminho] of Object.entries(configurados)) {
        if (typeof caminho !== 'string' || !caminho.trim()) {
            continue;
        }
        const resolvido = resolverCaminhoConfigurado(caminho, pasta);
        if (resolvido) {
            caminhos[realizacao] = resolvido;
        }
    }
    return Object.keys(caminhos).length > 0 ? caminhos : undefined;
}

/**
 * Ao mudar `delegua.definicoesModulos`, descarta as definições e as análises em cache e
 * analisa de novo os documentos visíveis.
 * @param reanalisar Análise de um documento, como a que a extensão faz ao abri-lo.
 */
export function registrarReanaliseAoMudarDefinicoesModulos(
    contexto: vscode.ExtensionContext,
    reanalisar: (documento: vscode.TextDocument) => Promise<unknown>
): void {
    contexto.subscriptions.push(
        vscode.workspace.onDidChangeConfiguration((evento) => {
            if (!evento.affectsConfiguration(SECAO_DEFINICOES_MODULOS)) {
                return;
            }
            limparCacheDefinicoesModulos();
            expirarTudo();
            for (const editor of vscode.window.visibleTextEditors) {
                reanalisar(editor.document).catch((erro) => {
                    console.error('Erro ao executar análises:', erro);
                });
            }
        })
    );
}
