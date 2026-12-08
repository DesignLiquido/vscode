// @ts-nocheck - Ignora erros de tipo nos mocks complexos
import { describe, it, expect, jest, beforeEach } from '@jest/globals';

// Mock do módulo vscode
jest.mock('vscode', () => ({
    DiagnosticSeverity: {
        Error: 0,
        Warning: 1,
        Information: 2,
        Hint: 3
    },
    DiagnosticTag: {
        Unnecessary: 1,
        Deprecated: 2
    },
    Diagnostic: class {
        range: any; message: string; severity: any;
        constructor(range: any, message: string, severity: any) {
            this.range = range;
            this.message = message;
            this.severity = severity;
        }
    },
    Range: class {
        start: any; end: any;
        constructor(startLine: number, startChar: number, endLine: number, endChar: number) {
            this.start = { line: startLine, character: startChar };
            this.end = { line: endLine, character: endChar };
        }
    },
    Uri: {
        file: (path: string) => ({ fsPath: path }),
        parse: (uri: string) => ({ fsPath: uri }),
    },
    FileType: {
        File: 1,
        Directory: 2
    },
    workspace: {

        getConfiguration: () => ({ get: () => undefined }),
        workspaceFolders: [],
        fs: {
            readDirectory: async () => [],
            readFile: async () => Buffer.from('{}')
        }
    }
}), { virtual: true });

// O pipeline de análise é o do LSP: aqui só se verifica o que a extensão lhe entrega.
jest.mock('@designliquido/delegua-lsp/analisador', () => ({
    EXTENSOES_SUPORTADAS: ['alg', 'birl', 'delegua', 'mapler', 'pitu', 'pitugues', 'por', 'poti', 'potigol', 'visualg'],
    executarAnalises: jest.fn(),
    criarClassesNativasDelegua: () => [],
}));

jest.mock('../../fontes/avaliacao-sintatica/avaliador-sintatico-analise', () => ({
    AvaliadorSintaticoAnalise: jest.fn()
}));

jest.mock('../../fontes/avaliacao-sintatica/avaliador-sintatico-pitugues-liquido', () => ({
    AvaliadorSintaticoPituguesLiquido: class { liquido = true; }
}));

jest.mock('../../fontes/analise-semantica/analisador-semantico-pitugues-liquido', () => ({
    AnalisadorSemanticoPituguesLiquido: class { liquido = true; }
}));

jest.mock('../../fontes/descobridor-definicoes', () => ({
    descobrirDefinicoes: async () => []
}));

jest.mock('../../fontes/analise-codigo/verificar-lincones', () => ({
    verificarConfiguracaoLincones: jest.fn()
}));

function criarUriLiquidoTeste(caminho: string): any {
    return {
        scheme: 'file',
        authority: '',
        path: caminho,
        fsPath: caminho,
        query: '',
        fragment: '',
        toString: () => `file://${caminho}`,
        with: (alteracoes: any) =>
            criarUriLiquidoTeste(alteracoes?.path ?? caminho),
    };
}

function criarContextoLiquidoTeste(linguagem = 'delegua'): any {
    return {
        raiz: criarUriLiquidoTeste('/workspace'),
        arquivoConfiguracao: criarUriLiquidoTeste('/workspace/configuracao.delprops'),
        arquetipo: 'mvc',
        linguagem,
    };
}

describe('analise-codigo/index', () => {
    let executarAnalises: any;
    let executarAnalisesLsp: any;
    let mockDocumento: any;
    let mockDiagnosticos: any;

    beforeEach(() => {
        jest.clearAllMocks();
        executarAnalises = require('../../fontes/analise-codigo/index').executarAnalises;
        executarAnalisesLsp = require('@designliquido/delegua-lsp/analisador').executarAnalises;
        executarAnalisesLsp.mockResolvedValue([]);
        require('../../fontes/analise-codigo/verificar-lincones').verificarConfiguracaoLincones.mockResolvedValue([]);
        require('../../fontes/avaliacao-sintatica/avaliador-sintatico-analise')
            .AvaliadorSintaticoAnalise.mockImplementation(function (this: any, contexto: any, caminhoArquivo: any) {
                Object.assign(this, {
                    contexto,
                    caminhoArquivo,
                    analisar: jest.fn(),
                    preCarregarDefinicoes: jest.fn().mockResolvedValue(undefined),
                    definirContextoLiquido: jest.fn(),
                    tiposDefinidosEmCodigo: {}
                });
            });

        mockDocumento = {
            fileName: '/workspace/test.delegua',
            languageId: 'delegua',
            version: 3,
            uri: {
                toString: () => 'file:///workspace/test.delegua'
            },
            getText: jest.fn().mockReturnValue('var x = 10\nescreva(x)'),
            lineCount: 2,
            lineAt: jest.fn((n: number) => ({ text: ['var x = 10', 'escreva(x)'][n] ?? '' }))
        };

        mockDiagnosticos = {
            set: jest.fn(),
            clear: jest.fn(),
            delete: jest.fn()
        };
    });

    /** Opções passadas ao pipeline do LSP na última chamada. */
    function opcoesPassadas(): any {
        const chamadas = executarAnalisesLsp.mock.calls;
        return chamadas[chamadas.length - 1][3];
    }

    describe('encaminhamento ao pipeline do LSP', () => {
        it.each(['delegua', 'pitugues', 'pitu', 'birl', 'mapler', 'alg', 'visualg', 'poti', 'potigol', 'por'])(
            'analisa arquivo .%s pelo pipeline do LSP',
            async (extensao) => {
                mockDocumento.fileName = `/workspace/test.${extensao}`;

                await executarAnalises(mockDocumento, mockDiagnosticos, async () => undefined);

                expect(executarAnalisesLsp).toHaveBeenCalledTimes(1);
                expect(mockDiagnosticos.set).toHaveBeenCalledWith(mockDocumento.uri, []);
            }
        );

        it('usa a última extensão do nome do arquivo', async () => {
            mockDocumento.fileName = '/workspace/projeto.v2/test.delegua';

            await executarAnalises(mockDocumento, mockDiagnosticos, async () => undefined);

            expect(executarAnalisesLsp).toHaveBeenCalledTimes(1);
        });

        it('não analisa extensão não suportada', async () => {
            mockDocumento.fileName = 'test.js';

            await executarAnalises(mockDocumento, mockDiagnosticos);

            expect(executarAnalisesLsp).not.toHaveBeenCalled();
            expect(mockDiagnosticos.set).not.toHaveBeenCalled();
        });

        it('não analisa arquivo sem extensão', async () => {
            mockDocumento.fileName = 'test';

            await executarAnalises(mockDocumento, mockDiagnosticos);

            expect(executarAnalisesLsp).not.toHaveBeenCalled();
            expect(mockDiagnosticos.set).not.toHaveBeenCalled();
        });

        it('entrega o documento no formato do LSP, com o ambiente da extensão', async () => {
            await executarAnalises(mockDocumento, mockDiagnosticos, async () => undefined);

            const [documentoLsp, chaveWorkspace, ambiente] = executarAnalisesLsp.mock.calls[0];
            expect(documentoLsp).toEqual({
                uri: 'file:///workspace/test.delegua',
                nomeArquivo: '/workspace/test.delegua',
                texto: 'var x = 10\nescreva(x)',
                linhas: ['var x = 10', 'escreva(x)'],
                versao: 3,
                languageId: 'delegua',
            });
            expect(chaveWorkspace).toBe('sem-workspace');
            expect(ambiente.sistemaArquivos).toBeDefined();
            expect(ambiente.caminhos).toBeDefined();
        });

        it('converte os diagnósticos do LSP para o VSCode', async () => {
            executarAnalisesLsp.mockResolvedValue([
                {
                    range: { start: { line: 0, character: 4 }, end: { line: 0, character: 5 } },
                    message: "Variável 'x' foi declarada mas nunca usada.",
                    severity: 2,
                    source: 'delegua',
                    code: 'SEMANTICO_VARIAVEL_NAO_UTILIZADA',
                    tags: [1],
                },
                {
                    range: { start: { line: 9, character: 0 }, end: { line: 9, character: 3 } },
                    message: 'Esperado expressão.',
                    severity: 1,
                    source: 'delegua',
                },
            ]);

            await executarAnalises(mockDocumento, mockDiagnosticos, async () => undefined);

            const [, publicados] = mockDiagnosticos.set.mock.calls[0];
            expect(publicados).toHaveLength(2);
            expect(publicados[0]).toMatchObject({
                message: "Variável 'x' foi declarada mas nunca usada.",
                severity: 1,
                source: 'delegua',
                code: 'SEMANTICO_VARIAVEL_NAO_UTILIZADA',
                tags: [1],
                range: { start: { line: 0, character: 4 }, end: { line: 0, character: 5 } },
            });
            // Erro: severidade do VSCode; linha além do fim limitada à última linha.
            expect(publicados[1].severity).toBe(0);
            expect(publicados[1].range.start.line).toBe(1);
        });

        it('publica lista vazia, sem lançar erro, quando o pipeline falha', async () => {
            executarAnalisesLsp.mockRejectedValue(new Error('falhou'));
            const espiaConsole = jest.spyOn(console, 'error').mockImplementation(() => undefined);

            await expect(executarAnalises(mockDocumento, mockDiagnosticos, async () => undefined)).resolves.toBeUndefined();

            expect(mockDiagnosticos.set).toHaveBeenCalledWith(mockDocumento.uri, []);
            espiaConsole.mockRestore();
        });

        it('acrescenta os diagnósticos de configuração do LinConEs', async () => {
            const { verificarConfiguracaoLincones } = require('../../fontes/analise-codigo/verificar-lincones');
            const diagnosticoLincones = { message: 'configuração inválida' };
            verificarConfiguracaoLincones.mockResolvedValueOnce([diagnosticoLincones]);

            await executarAnalises(mockDocumento, mockDiagnosticos, async () => undefined);

            const [, publicados] = mockDiagnosticos.set.mock.calls[0];
            expect(publicados).toEqual([diagnosticoLincones]);
        });
    });

    describe('analisadores de Delégua', () => {
        async function criarAnalisadoresDelegua(tipos: Record<string, any>, contexto: any) {
            const modulo = require('../../fontes/avaliacao-sintatica/avaliador-sintatico-analise');
            modulo.AvaliadorSintaticoAnalise.mockImplementationOnce(function (this: any, contexto: any, caminhoArquivo: any) {
                Object.assign(this, {
                    contexto,
                    caminhoArquivo,
                    analisar: jest.fn(),
                    preCarregarDefinicoes: jest.fn().mockResolvedValue(undefined),
                    definirContextoLiquido: jest.fn(),
                    tiposDefinidosEmCodigo: tipos,
                });
            });
            await executarAnalises(mockDocumento, mockDiagnosticos, async () => contexto);
            const opcoes = opcoesPassadas();
            const analisadores = await opcoes.fabricas.delegua({ uri: 'file:///workspace/test.delegua' }, undefined);
            return { opcoes, analisadores };
        }

        it('usa o avaliador de importações do LSP, a partir do caminho do arquivo', async () => {
            const { analisadores } = await criarAnalisadoresDelegua({}, undefined);

            expect(analisadores.avaliadorSintatico.caminhoArquivo).toBe('/workspace/test.delegua');
            expect(analisadores.avaliadorSintatico.contexto.ambiente).toBeDefined();
            expect(analisadores.avaliadorSintatico.definirContextoLiquido).toHaveBeenCalledWith(false);
            expect(analisadores.avaliadorSintatico.preCarregarDefinicoes).toHaveBeenCalled();
            expect(analisadores.lexador).toBeDefined();
            expect(analisadores.analisadorSemantico).toBeDefined();
        });

        it('fora de projeto Líquido, não adiciona aliases e usa a chave de definições normal', async () => {
            const liquido = { simbolo: { lexema: 'Liquido' } };
            const { opcoes, analisadores } = await criarAnalisadoresDelegua({ Liquido: liquido }, undefined);

            expect(Object.keys(analisadores.avaliadorSintatico.tiposDefinidosEmCodigo)).toEqual(['Liquido']);
            expect(opcoes.chaveDefinicoes()).toBe('sem-workspace::normal');
        });

        it('em projeto Líquido, adiciona aliases minúsculos distintos dos originais', async () => {
            const liquido = { simbolo: { lexema: 'Liquido', linha: 4 }, caminhoArquivoDefinicao: '/def/liquido.delegua' };
            const requisicao = { simbolo: { lexema: 'Requisicao' } };
            const resposta = { simbolo: { lexema: 'Resposta' } };
            const { analisadores } = await criarAnalisadoresDelegua(
                { Liquido: liquido, Requisicao: requisicao, Resposta: resposta },
                criarContextoLiquidoTeste()
            );

            const tipos = analisadores.avaliadorSintatico.tiposDefinidosEmCodigo;
            expect(Object.keys(tipos).sort()).toEqual(
                ['Liquido', 'Requisicao', 'Resposta', 'liquido', 'requisicao', 'resposta'].sort()
            );
            expect(tipos.liquido).not.toBe(liquido);
            expect(tipos.liquido.simbolo).toEqual({ lexema: 'liquido', linha: 4 });
            expect(tipos.liquido.caminhoArquivoDefinicao).toBe('/def/liquido.delegua');
            expect(analisadores.avaliadorSintatico.definirContextoLiquido).toHaveBeenCalledWith(true);
        });

        it('em projeto Líquido sem classes de contexto, não adiciona nada', async () => {
            const { analisadores } = await criarAnalisadoresDelegua({}, criarContextoLiquidoTeste());

            expect(analisadores.avaliadorSintatico.tiposDefinidosEmCodigo).toEqual({});
        });

        it('em projeto Líquido, usa a chave de definições do projeto', async () => {
            const { opcoes } = await criarAnalisadoresDelegua({}, criarContextoLiquidoTeste());

            expect(opcoes.chaveDefinicoes()).toBe('file:///workspace::liquido::mvc::delegua');
        });
    });

    describe('analisadores de Pituguês', () => {
        it('usa os analisadores Líquido em projeto Líquido de Pituguês', async () => {
            mockDocumento.fileName = '/workspace/test.pitugues';
            await executarAnalises(mockDocumento, mockDiagnosticos, async () => criarContextoLiquidoTeste('pitugues'));

            const analisadores = await opcoesPassadas().fabricas.pitugues();

            expect(analisadores.avaliadorSintatico.liquido).toBe(true);
            expect(analisadores.analisadorSemantico.liquido).toBe(true);
        });

        it('usa os analisadores padrão fora de projeto Líquido', async () => {
            mockDocumento.fileName = '/workspace/test.pitugues';
            await executarAnalises(mockDocumento, mockDiagnosticos, async () => undefined);

            const analisadores = await opcoesPassadas().fabricas.pitugues();

            expect(analisadores.avaliadorSintatico.liquido).toBeUndefined();
            expect(analisadores.analisadorSemantico.liquido).toBeUndefined();
        });
    });
});
