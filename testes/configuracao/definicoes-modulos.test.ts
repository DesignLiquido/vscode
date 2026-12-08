// @ts-nocheck - Mock do VSCode simplificado
import { describe, it, expect, beforeEach, jest } from '@jest/globals';

jest.mock('vscode', () => {
    class Uri {
        constructor(public fsPath: string) {}
        static file(caminho: string) { return new Uri(caminho); }
        static joinPath(base: Uri, ...partes: string[]) {
            return new Uri([base.fsPath.replace(/[\\/]$/, ''), ...partes].join('\\'));
        }
    }
    const estado = { configuracao: {}, ouvintes: [] as any[], pasta: undefined as any, editores: [] as any[] };
    return {
        Uri,
        __estado: estado,
        workspace: {
            get workspaceFolders() { return estado.pasta ? [estado.pasta] : []; },
            getWorkspaceFolder: () => estado.pasta,
            getConfiguration: (secao: string) => ({ get: (chave: string) => estado.configuracao[`${secao}.${chave}`] }),
            onDidChangeConfiguration: (ouvinte: any) => {
                estado.ouvintes.push(ouvinte);
                return { dispose: () => undefined };
            },
        },
        window: { get visibleTextEditors() { return estado.editores; } },
    };
}, { virtual: true });

const limparCacheDefinicoesModulos = jest.fn();
const expirarTudo = jest.fn();
jest.mock('@designliquido/delegua-lsp/definicoes-modulos/leitor', () => ({ limparCacheDefinicoesModulos }));
jest.mock('@designliquido/delegua-lsp/analise/cache-analise', () => ({ expirarTudo }));

import * as vscode from 'vscode';
import {
    caminhosDefinicoesModulosConfigurados,
    registrarReanaliseAoMudarDefinicoesModulos,
} from '../../fontes/configuracao/definicoes-modulos';

const estado = (vscode as any).__estado;
const uriDocumento = vscode.Uri.file('D:\\projeto\\principal.delegua');

describe('configuração das definições de módulos', () => {
    beforeEach(() => {
        estado.configuracao = {};
        estado.ouvintes = [];
        estado.editores = [];
        estado.pasta = { uri: vscode.Uri.file('D:\\projeto') };
        jest.clearAllMocks();
    });

    it('não informa caminhos quando nada está configurado', () => {
        expect(caminhosDefinicoesModulosConfigurados(uriDocumento)).toBeUndefined();
        estado.configuracao['delegua.definicoesModulos.caminhos'] = { llvm: '  ' };
        expect(caminhosDefinicoesModulosConfigurados(uriDocumento)).toBeUndefined();
    });

    it('resolve caminhos absolutos, relativos e com ${workspaceFolder}', () => {
        estado.configuracao['delegua.definicoesModulos.caminhos'] = {
            llvm: '../delegua-llvm/definicoes-modulos.json',
            node: '${workspaceFolder}/defs/node.json',
            cgd: 'C:\\defs\\cgd.json',
        };
        expect(caminhosDefinicoesModulosConfigurados(uriDocumento)).toEqual({
            llvm: 'D:/projeto/../delegua-llvm/definicoes-modulos.json',
            node: 'D:/projeto/defs/node.json',
            cgd: 'C:/defs/cgd.json',
        });
    });

    it('ignora caminhos relativos sem pasta de trabalho', () => {
        estado.pasta = undefined;
        estado.configuracao['delegua.definicoesModulos.caminhos'] = { llvm: 'defs/llvm.json', node: '/defs/node.json' };
        expect(caminhosDefinicoesModulosConfigurados(uriDocumento)).toEqual({ node: '/defs/node.json' });
    });

    it('limpa as caches e analisa de novo os documentos visíveis ao mudar a configuração', () => {
        const contexto = { subscriptions: [] as any[] };
        const reanalisar = jest.fn(async () => undefined);
        estado.editores = [{ document: 'a' }, { document: 'b' }];
        registrarReanaliseAoMudarDefinicoesModulos(contexto as any, reanalisar);
        expect(contexto.subscriptions).toHaveLength(1);

        estado.ouvintes[0]({ affectsConfiguration: (secao: string) => secao === 'delegua.estilizador' });
        expect(reanalisar).not.toHaveBeenCalled();

        estado.ouvintes[0]({ affectsConfiguration: (secao: string) => secao === 'delegua.definicoesModulos' });
        expect(limparCacheDefinicoesModulos).toHaveBeenCalled();
        expect(expirarTudo).toHaveBeenCalled();
        expect(reanalisar.mock.calls.map((chamada) => chamada[0])).toEqual(['a', 'b']);
    });
});
