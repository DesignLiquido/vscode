// @ts-nocheck
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import * as vscode from 'vscode';

jest.mock('vscode', () => ({
    window: {
        activeTextEditor: undefined,
        onDidChangeActiveTextEditor: jest.fn(() => ({ dispose: jest.fn() })),
        showInformationMessage: jest.fn(),
        showErrorMessage: jest.fn(),
        showInputBox: jest.fn(async () => undefined),
        showTextDocument: jest.fn(),
        registerWebviewViewProvider: jest.fn(() => ({ dispose: jest.fn() })),
    },
    workspace: {
        workspaceFolders: undefined,
        registerTextDocumentContentProvider: jest.fn(() => ({ dispose: jest.fn() })),
        fs: {
            writeFile: jest.fn(async () => undefined),
        },
        openTextDocument: jest.fn(),
        findFiles: jest.fn(async () => []),
        onDidOpenTextDocument: jest.fn(() => ({ dispose: jest.fn() })),
        onDidSaveTextDocument: jest.fn(() => ({ dispose: jest.fn() })),
        onDidCloseTextDocument: jest.fn(() => ({ dispose: jest.fn() })),
        onDidCreateFiles: jest.fn(() => ({ dispose: jest.fn() })),
        onDidDeleteFiles: jest.fn(() => ({ dispose: jest.fn() })),
        onDidRenameFiles: jest.fn(() => ({ dispose: jest.fn() })),
        onDidChangeTextDocument: jest.fn(() => ({ dispose: jest.fn() })),

        onDidChangeConfiguration: jest.fn(() => ({ dispose: jest.fn() })),
    },
    tasks: {
        registerTaskProvider: jest.fn(() => ({ dispose: jest.fn() })),
        fetchTasks: jest.fn(() => Promise.resolve([])),
        executeTask: jest.fn(() => Promise.resolve())
    },
    languages: {
        createDiagnosticCollection: jest.fn(() => ({ delete: jest.fn(), dispose: jest.fn() })),
        registerCodeActionsProvider: jest.fn(() => ({ dispose: jest.fn() })),
        registerDocumentFormattingEditProvider: jest.fn(() => ({ dispose: jest.fn() })),
        registerCompletionItemProvider: jest.fn(() => ({ dispose: jest.fn() })),
        registerHoverProvider: jest.fn(() => ({ dispose: jest.fn() })),
        registerDocumentLinkProvider: jest.fn(() => ({ dispose: jest.fn() })),
        registerDefinitionProvider: jest.fn(() => ({ dispose: jest.fn() })),
        registerReferenceProvider: jest.fn(() => ({ dispose: jest.fn() })),
        registerRenameProvider: jest.fn(() => ({ dispose: jest.fn() })),
        registerSignatureHelpProvider: jest.fn(() => ({ dispose: jest.fn() })),
        registerDocumentSymbolProvider: jest.fn(() => ({ dispose: jest.fn() })),
        registerFoldingRangeProvider: jest.fn(() => ({ dispose: jest.fn() })),
        registerCodeLensProvider: jest.fn(() => ({ dispose: jest.fn() })),
        registerInlayHintsProvider: jest.fn(() => ({ dispose: jest.fn() })),
        registerDocumentSemanticTokensProvider: jest.fn(() => ({ dispose: jest.fn() })),
        registerWorkspaceSymbolProvider: jest.fn(() => ({ dispose: jest.fn() }))
    },
    SemanticTokens: class {
        constructor(data: Uint32Array) { this.data = data; }
    },
    commands: {
        registerCommand: jest.fn(() => ({ dispose: jest.fn() })),
    },
    Uri: {
        file: jest.fn((path: string) => ({ fsPath: path, path })),
        joinPath: jest.fn((base: any, nome: string) => ({
            fsPath: `${base?.fsPath || ''}/${nome}`,
            path: `${base?.path || ''}/${nome}`,
        })),
    },
}), { virtual: true });

jest.mock('../fontes/traducao/index-web', () => ({
    __esModule: true,
    default: { traduzir: jest.fn(async () => undefined) },
}));

jest.mock('../fontes/depuracao/configuracao-depuracao', () => ({ configurarDepuracao: jest.fn() }));
jest.mock('../fontes/documentacao-em-editor', () => ({
    DeleguaProvedorDocumentacaoEmEditor: class {},
    DeleguaProvedorLinksDocumentacao: class {},
    FolesProvedorDocumentacaoEmEditor: class {},
    LinConEsProvedorDocumentacaoEmEditor: class {},
    VisuAlgProvedorDocumentacaoEmEditor: class {},
    LmhtProvedorDocumentacaoEmEditor: class {},
    PortugolStudioProvedorDocumentacaoEmEditor: class {},
    PituguesProvedorDocumentacaoEmEditor: class {},
}));
jest.mock('../fontes/completude', () => ({
    DeleguaProvedorCompletude: class {},
    FolesProvedorCompletude: class {},
    LiquidoProvedorCompletude: class {},
    VisuAlgProvedorCompletude: class {},
    LmhtProvedorCompletude: class {},
    PortugolStudioProvedorCompletude: class {},
}));

jest.mock('../fontes/formatadores/delegua-provedor-formatacao', () => ({ DeleguaProvedorFormatacao: class {} }));
jest.mock('../fontes/formatadores/visualg-provedor-formatacao', () => ({ VisualgProvedorFormatacao: class {} }));
jest.mock('../fontes/formatadores/mapler-provedor-formatacao', () => ({ MaplerProvedorFormatacao: class {} }));
jest.mock('../fontes/formatadores/potigol-provedor-formatacao', () => ({ PotigolProvedorFormatacao: class {} }));
jest.mock('../fontes/formatadores/portugol-studio-provedor-formatacao', () => ({ PortugolStudioProvedorFormatacao: class {} }));
jest.mock('../fontes/formatadores/pitugues-provedor-formatacao', () => ({ PituguesProvedorFormatacao: class {} }));

jest.mock('../fontes/analise-codigo', () => ({ executarAnalises: jest.fn(async () => undefined) }));
jest.mock('../fontes/assinaturas-metodos', () => ({ DeleguaProvedorAssinaturaMetodos: class {} }));
jest.mock('../fontes/linguagens/lmht/fechamento-estruturas', () => ({ tentarFecharTagLmht: jest.fn() }));
jest.mock('../fontes/visoes', () => ({
    ProvedorVisaoEntradaSaida: class {
        static viewType = 'delegua.entradaSaida';
        ativarVisao() {}
    },
    ProvedorVisaoEntradaSaidaWeb: class {
        static viewType = 'delegua.entradaSaida';
        constructor(_extensionUri: any) {}
        resolveWebviewView() {}
    },
}));
jest.mock('../fontes/depuracao/fabricas/fabrica-adaptador-depuracao-web', () => ({
    FabricaAdaptadorDepuracaoWeb: class {},
}));
jest.mock('../fontes/visoes/fluxogramas/gerenciador-visoes-fluxograma', () => ({
    GerenciadorVisoesFluxograma: { descartar: jest.fn() },
}));
jest.mock('../fontes/visoes/fluxogramas/geracao-fluxogramas-web', () => ({ gerarFluxogramaWeb: jest.fn(async () => undefined) }));
jest.mock('../fontes/acoes-codigo/delegua-provedor-acoes-codigo', () => ({
    DeleguaProvedorAcoesCodigo: class { static tiposAcoesRapidas = []; },
}));
jest.mock('../fontes/definicao', () => ({
    DeleguaProvedorDefinicao: class {},
    ESQUEMA_DOCUMENTO_NATIVO: 'delegua-nativo',
    ProvedorDocumentoNativo: class {},
}));
jest.mock('../fontes/referencias', () => ({ DeleguaProvedorReferencias: class {} }));
jest.mock('../fontes/renomeacao', () => ({ DeleguaProvedorRenomeacao: class {} }));
jest.mock('@designliquido/delegua-lsp/analise/cache-analise');
jest.mock('@designliquido/delegua-lsp/analise/cache-definicoes');

jest.mock('../fontes/simbolos-documento/delegua', () => ({ DeleguaProvedorSimbolosDocumento: class {} }));
jest.mock('../fontes/simbolos-documento/pitugues', () => ({ PituguesProvedorSimbolosDocumento: class {} }));
jest.mock('../fontes/simbolos-documento/foles', () => ({ FolesProvedorSimbolosDocumento: class {} }));
jest.mock('../fontes/simbolos-documento/lmht', () => ({ LmhtProvedorSimbolosDocumento: class {} }));
jest.mock('../fontes/simbolos-documento/lincones', () => ({ LinConEsProvedorSimbolosDocumento: class {} }));
jest.mock('../fontes/simbolos-documento/delprops', () => ({ DelpropsProvedorSimbolosDocumento: class {} }));
jest.mock('../fontes/simbolos-documento/visualg', () => ({ VisualgProvedorSimbolosDocumento: class {} }));
jest.mock('../fontes/simbolos-documento/mapler', () => ({ MaplerProvedorSimbolosDocumento: class {} }));
jest.mock('../fontes/simbolos-documento/potigol', () => ({ PotigolProvedorSimbolosDocumento: class {} }));
jest.mock('../fontes/simbolos-documento/portugolstudio', () => ({ PortugolStudioProvedorSimbolosDocumento: class {} }));
jest.mock('../fontes/simbolos-documento/birl', () => ({ BirlProvedorSimbolosDocumento: class {} }));
jest.mock('../fontes/simbolos-documento/egua', () => ({ EguaProvedorSimbolosDocumento: class {} }));

jest.mock('../fontes/dobramento/delegua-base', () => ({ declaracoesParaRangesDobramento: jest.fn(() => []) }));
jest.mock('../fontes/dobramento/delegua', () => ({ DeleguaProvedorDobramento: class {} }));
jest.mock('../fontes/dobramento/pitugues', () => ({ PituguesProvedorDobramento: class {} }));
jest.mock('../fontes/dobramento/foles', () => ({ FolesProvedorDobramento: class {} }));
jest.mock('../fontes/dobramento/lmht', () => ({ LmhtProvedorDobramento: class {} }));
jest.mock('../fontes/dobramento/mapler', () => ({ MaplerProvedorDobramento: class {} }));
jest.mock('../fontes/dobramento/potigol', () => ({ PotigolProvedorDobramento: class {} }));
jest.mock('../fontes/dobramento/visualg', () => ({ VisualgProvedorDobramento: class {} }));
jest.mock('../fontes/dobramento/portugolstudio', () => ({ PortugolStudioProvedorDobramento: class {} }));
jest.mock('../fontes/dobramento/birl', () => ({ BirlProvedorDobramento: class {} }));
jest.mock('../fontes/dobramento/egua', () => ({ EguaProvedorDobramento: class {} }));

jest.mock('../fontes/lentes-codigo/delegua-base', () => ({ declaracoesParaLentes: jest.fn(() => []), criarLenteReferencias: jest.fn() }));
jest.mock('../fontes/lentes-codigo/delegua', () => ({ DeleguaProvedorLentesCodigo: class {} }));

jest.mock('../fontes/dicas-insercao/delegua-base', () => ({ declaracoesParaDicasInsercao: jest.fn(() => []) }));
jest.mock('../fontes/dicas-insercao/delegua', () => ({ DeleguaProvedorDicasInsercao: class {} }));
jest.mock('../fontes/dicas-insercao/pitugues', () => ({ PituguesProvedorDicasInsercao: class {} }));

jest.mock('../fontes/tokens-semanticos/delegua-base', () => ({ declaracoesParaTokensSemanticos: jest.fn(() => new (require('vscode').SemanticTokens)(new Uint32Array(0))), LEGENDA_TOKENS_SEMANTICOS: { tokenTypes: [], tokenModifiers: [] }, extrairTokensDeDocumento: jest.fn(() => []), tokensParaSemanticTokens: jest.fn(() => new (require('vscode').SemanticTokens)(new Uint32Array(0))) }));
jest.mock('../fontes/tokens-semanticos/delegua', () => ({ DeleguaProvedorTokensSemanticos: class {}, LEGENDA_TOKENS_SEMANTICOS: { tokenTypes: [], tokenModifiers: [] } }));
jest.mock('../fontes/tokens-semanticos/pitugues', () => ({ PituguesProvedorTokensSemanticos: class {}, LEGENDA_TOKENS_SEMANTICOS: { tokenTypes: [], tokenModifiers: [] } }));

jest.mock('../fontes/simbolos-trabalho/delegua', () => ({ DeleguaProvedorSimbolosTrabalho: class {} }));

import tradutorWeb from '../fontes/traducao/index-web';
import { executarAnalises } from '../fontes/analise-codigo';
import { tentarFecharTagLmht } from '../fontes/linguagens/lmht/fechamento-estruturas';
import {
    expirarResultado,
    expirarResultados,
    expirarResultadosPorDependenciaArquivo,
    expirarTudo,
} from '@designliquido/delegua-lsp/analise/cache-analise';
import { expirarTodasDefinicoes } from '@designliquido/delegua-lsp/analise/cache-definicoes';
import { GerenciadorVisoesFluxograma } from '../fontes/visoes/fluxogramas/gerenciador-visoes-fluxograma';
import { activate, deactivate } from '../fontes/extensao-web';

function obterComando(nomeComando: string): (...argumentos: any[]) => Promise<void> | void {
    const chamada = (vscode.commands.registerCommand as jest.Mock).mock.calls.find(
        ([nome]) => nome === nomeComando
    );
    return chamada?.[1];
}

describe('Extensão Web', () => {
    beforeEach(() => {
        jest.clearAllMocks();

        const criarDisposable = () => ({ dispose: jest.fn() });
        (vscode.workspace.onDidOpenTextDocument as jest.Mock).mockImplementation(() => criarDisposable());
        (vscode.workspace.onDidSaveTextDocument as jest.Mock).mockImplementation(() => criarDisposable());
        (vscode.workspace.onDidCloseTextDocument as jest.Mock).mockImplementation(() => criarDisposable());
        (vscode.workspace.onDidCreateFiles as jest.Mock).mockImplementation(() => criarDisposable());
        (vscode.workspace.onDidDeleteFiles as jest.Mock).mockImplementation(() => criarDisposable());
        (vscode.workspace.onDidRenameFiles as jest.Mock).mockImplementation(() => criarDisposable());
        (vscode.workspace.onDidChangeTextDocument as jest.Mock).mockImplementation(() => criarDisposable());

        (vscode.workspace.onDidChangeConfiguration as jest.Mock).mockImplementation(() => criarDisposable());
        (vscode.window.onDidChangeActiveTextEditor as jest.Mock).mockImplementation(() => criarDisposable());
        (vscode.languages.createDiagnosticCollection as jest.Mock).mockImplementation(() => ({
            delete: jest.fn(),
            dispose: jest.fn(),
        }));
        (vscode.workspace.findFiles as jest.Mock).mockResolvedValue([]);
    });

    it('registra provedor de renomeação de símbolos para Delégua e Pituguês', () => {
        const context: any = {
            subscriptions: [],
            extensionUri: vscode.Uri.file('/test/path'),
        };

        activate(context);

        expect(vscode.languages.registerRenameProvider).toHaveBeenCalledWith(
            [{ language: 'delegua' }, { language: 'pitugues' }],
            expect.anything()
        );
    });

    it('expira cache ao salvar arquivo de dependência do projeto', () => {
        const context: any = { subscriptions: [], extensionUri: vscode.Uri.file('/test/path') };
        activate(context);

        const callback = (vscode.workspace.onDidSaveTextDocument as jest.Mock).mock.calls[0][0];
        callback({ uri: { path: '/projeto/package.json' } });

        expect(expirarTudo).toHaveBeenCalledWith('dependencias-atualizadas');
        expect(expirarTodasDefinicoes).toHaveBeenCalledWith('dependencias-atualizadas');
    });

    it('expira resultados de arquivo e dependências ao criar arquivos', () => {
        const context: any = { subscriptions: [], extensionUri: vscode.Uri.file('/test/path') };
        activate(context);

        const callback = (vscode.workspace.onDidCreateFiles as jest.Mock).mock.calls[0][0];
        callback({
            files: [
                { path: '/projeto/novo.delegua', toString: () => 'file:///projeto/novo.delegua' },
                { path: '/projeto/notas.txt', toString: () => 'file:///projeto/notas.txt' },
            ],
        });

        expect(expirarResultados).toHaveBeenCalledWith(
            ['file:///projeto/novo.delegua', 'file:///projeto/notas.txt'],
            'arquivo-criado'
        );
        expect(expirarResultadosPorDependenciaArquivo).toHaveBeenCalledWith(
            ['/projeto/novo.delegua'],
            'arquivo-linguagem-criado'
        );
    });

    it('expira resultados de arquivo ao fechar documento', () => {
        const context: any = { subscriptions: [], extensionUri: vscode.Uri.file('/test/path') };
        activate(context);

        const callback = (vscode.workspace.onDidCloseTextDocument as jest.Mock).mock.calls[0][0];
        callback({ uri: { toString: () => 'file:///projeto/arquivo.delegua' } });

        expect(expirarResultado).toHaveBeenCalledWith('file:///projeto/arquivo.delegua', 'documento-fechado');
    });

    it('encaminha fechamento de tags para LMHT', () => {
        jest.useFakeTimers();
        try {
            const context: any = { subscriptions: [], extensionUri: vscode.Uri.file('/test/path') };
            activate(context);

            const callback = (vscode.workspace.onDidChangeTextDocument as jest.Mock).mock.calls[0][0];
            const evento = { document: { languageId: 'lmht' } } as any;

            callback(evento);

            expect(tentarFecharTagLmht).toHaveBeenCalledWith(evento);

            // Descarta o setTimeout de debounce (500ms) agendado pelo handler:
            // se deixado como timer real, dispara depois que o teste termina,
            // já com os mocks deste arquivo resetados, derrubando o worker do Jest.
            jest.clearAllTimers();
        } finally {
            jest.useRealTimers();
        }
    });

    it('executa tradução web e mostra erro quando tradutor falha', async () => {
        const context: any = { subscriptions: [], extensionUri: vscode.Uri.file('/test/path') };
        (tradutorWeb.traduzir as jest.Mock).mockRejectedValueOnce(new Error('falhou'));

        activate(context);
        const comando = obterComando('extension.designliquido.traduzir.css.para.foles');
        await comando();

        expect(tradutorWeb.traduzir).toHaveBeenCalledWith('css', 'foles', '');
        expect(vscode.window.showErrorMessage).toHaveBeenCalledWith('Erro na tradução web: falhou');
    });

    it('criar arquivo pituguês mostra erro sem pasta aberta', async () => {
        const context: any = { subscriptions: [], extensionUri: vscode.Uri.file('/test/path') };
        (vscode.workspace as any).workspaceFolders = undefined;

        activate(context);
        const comando = obterComando('extension.designliquido.criarArquivoPitugues');
        await comando();

        expect(vscode.window.showErrorMessage).toHaveBeenCalledWith('Nenhuma pasta aberta no VS Code.');
        expect(vscode.workspace.fs.writeFile).not.toHaveBeenCalled();
    });

    it('criar arquivo pituguês grava arquivo e abre no editor', async () => {
        const context: any = { subscriptions: [], extensionUri: vscode.Uri.file('/test/path') };
        (vscode.workspace as any).workspaceFolders = [{ uri: { fsPath: '/workspace', path: '/workspace' } }];
        (vscode.window.showInputBox as jest.Mock).mockResolvedValueOnce('novo-arquivo');
        (vscode.workspace.openTextDocument as jest.Mock).mockResolvedValueOnce({ uri: { path: '/workspace/novo-arquivo.pitugues' } });

        activate(context);
        const comando = obterComando('extension.designliquido.criarArquivoPitugues');
        await comando();

        expect(vscode.workspace.fs.writeFile).toHaveBeenCalled();
        expect(vscode.window.showInformationMessage).toHaveBeenCalledWith('Arquivo criado: novo-arquivo.pitugues');
        expect(vscode.window.showTextDocument).toHaveBeenCalled();
    });

    it('deactivate descarta gerenciador de fluxogramas', () => {
        deactivate();
        expect(GerenciadorVisoesFluxograma.descartar).toHaveBeenCalled();
    });
});
