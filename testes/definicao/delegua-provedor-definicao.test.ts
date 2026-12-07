// @ts-nocheck
import { describe, it, expect, jest, beforeEach } from '@jest/globals';

jest.mock('vscode', () => {
    class Uri {
        constructor(public scheme: string, public path: string, public _uri: string) {}
        static parse(texto: string) {
            const [esquema, ...resto] = texto.split(':');
            return new Uri(esquema, resto.join(':').replace(/^\/\/\//, '/'), texto);
        }
        static file(caminho: string) { return new Uri('file', caminho, `file:///${caminho}`); }
        toString() { return this._uri; }
    }
    return {
        Uri,
        Location: class Location {
            constructor(public uri: any, public range: any) {}
        },
        Range: class Range {
            start: any; end: any;
            constructor(linhaInicio, colunaInicio, linhaFim, colunaFim) {
                this.start = { line: linhaInicio, character: colunaInicio };
                this.end = { line: linhaFim, character: colunaFim };
            }
        },
        FileType: { Directory: 2 },
        workspace: { fs: {} },
    };
}, { virtual: true });

jest.mock('@designliquido/delegua-lsp');
jest.mock('../../fontes/analise-codigo/garantia-analise', () => ({
    obterResultadoAnalise: jest.fn(),
}));

import { Lexador } from '@designliquido/delegua/lexador';
import { AvaliadorSintatico } from '@designliquido/delegua/avaliador-sintatico';
import { DeleguaProvedorDefinicao } from '../../fontes/definicao/delegua-provedor-definicao';

const codigo = [
    'classe MeuErro herda Excecao {',          // 1
    '    construtor(mensagem: texto) {',        // 2
    '        super.construtor(mensagem)',       // 3
    '    }',                                    // 4
    '}',                                        // 5
    '',                                         // 6
    'funcao f(tag: texto): texto {',            // 7
    '    var resto = tag',                      // 8
    '    resto = resto.subtexto(1, 2)',         // 9
    '    escreva(resto)',                       // 10
    '    retorna resto',                        // 11
    '}',                                        // 12
];

function criarDocumento() {
    const texto = codigo.join('\n');
    return {
        uri: { toString: () => 'file:///teste.delegua', scheme: 'file' },
        fileName: '/teste.delegua',
        getText: () => texto,
        lineAt: (linha: number) => ({ text: codigo[linha] ?? '' }),
        version: 1,
        languageId: 'delegua',
    };
}

async function analisar() {
    const lexador = new Lexador();
    const retornoLexador = lexador.mapear(codigo.map(l => l + '\0'), 1);
    const retorno = await new AvaliadorSintatico().analisar(retornoLexador, 1);
    return { avaliadorSintatico: retorno, declaracoesPreCarregadas: [] };
}

function posicaoDe(linha: number, palavra: string, ocorrencia = 0) {
    let indice = -1;
    for (let i = 0; i <= ocorrencia; i++) {
        indice = codigo[linha - 1].indexOf(palavra, indice + 1);
    }
    return { line: linha - 1, character: indice + 1 };
}

describe('definicao/DeleguaProvedorDefinicao', () => {
    let provedor;
    let lspMock;
    let garantiaMock;

    beforeEach(async () => {
        jest.clearAllMocks();
        lspMock = jest.requireMock('@designliquido/delegua-lsp');
        lspMock.proverDefinicao.mockReturnValue(undefined);
        garantiaMock = jest.requireMock('../../fontes/analise-codigo/garantia-analise');
        garantiaMock.obterResultadoAnalise.mockResolvedValue(await analisar());
        provedor = new DeleguaProvedorDefinicao();
    });

    it('garante a análise do documento antes de procurar a definição', async () => {
        const documento = criarDocumento();
        await provedor.provideDefinition(documento, posicaoDe(10, 'escreva'), {});
        expect(garantiaMock.obterResultadoAnalise).toHaveBeenCalledWith(documento);
    });

    it('retorna undefined fora de palavras', async () => {
        expect(await provedor.provideDefinition(criarDocumento(), { line: 5, character: 0 }, {})).toBeUndefined();
    });

    it('converte Location do LSP, ajustando a coluna que começa em 1', async () => {
        lspMock.proverDefinicao.mockReturnValue({
            uri: 'file:///definicao.delegua',
            range: { start: { line: 2, character: 8 }, end: { line: 2, character: 16 } },
        });

        const resultado = await provedor.provideDefinition(criarDocumento(), posicaoDe(1, 'MeuErro'), {});
        expect(resultado.uri.toString()).toBe('file:///definicao.delegua');
        expect(resultado.range.start).toEqual({ line: 2, character: 7 });
        expect(resultado.range.end).toEqual({ line: 2, character: 15 });
    });

    it('passa documento e posição corretos para o LSP', async () => {
        const posicao = posicaoDe(1, 'MeuErro');
        await provedor.provideDefinition(criarDocumento(), posicao, {});
        expect(lspMock.proverDefinicao).toHaveBeenCalledWith(
            expect.objectContaining({ uri: 'file:///teste.delegua', languageId: 'delegua' }),
            { line: posicao.line, character: posicao.character },
            expect.anything()
        );
    });

    it('localiza variável local na função em que está', async () => {
        const resultado = await provedor.provideDefinition(criarDocumento(), posicaoDe(10, 'resto'), {});
        expect(resultado.uri.toString()).toBe('file:///teste.delegua');
        expect(resultado.range.start).toEqual({ line: 7, character: 8 });
    });

    it('localiza parâmetro da função', async () => {
        const resultado = await provedor.provideDefinition(criarDocumento(), posicaoDe(8, 'tag'), {});
        expect(resultado.range.start).toEqual({ line: 6, character: 9 });
    });

    it('leva método de texto ao documento de elementos nativos', async () => {
        const resultado = await provedor.provideDefinition(criarDocumento(), posicaoDe(9, 'subtexto'), {});
        expect(resultado.uri.toString()).toBe('delegua-nativo:/texto.delegua');
        expect(lspMock.proverDefinicao).not.toHaveBeenCalled();
    });

    it('leva classe nativa ao documento de classes nativas', async () => {
        const resultado = await provedor.provideDefinition(criarDocumento(), posicaoDe(1, 'Excecao'), {});
        expect(resultado.uri.toString()).toBe('delegua-nativo:/classes.delegua');
    });

    it('leva `super` à superclasse e `super.construtor` ao construtor dela', async () => {
        const superClasse = await provedor.provideDefinition(criarDocumento(), posicaoDe(3, 'super'), {});
        const construtor = await provedor.provideDefinition(criarDocumento(), posicaoDe(3, 'construtor'), {});
        expect(superClasse.uri.toString()).toBe('delegua-nativo:/classes.delegua');
        expect(construtor.uri.toString()).toBe('delegua-nativo:/classes.delegua');
        expect(construtor.range.start.line).toBeGreaterThan(superClasse.range.start.line);
    });

    it('leva função nativa chamada ao documento de funções nativas', async () => {
        const resultado = await provedor.provideDefinition(criarDocumento(), posicaoDe(10, 'escreva'), {});
        expect(resultado.uri.toString()).toBe('delegua-nativo:/funcoes.delegua');
    });

    it('não confunde tipo com função nativa de mesmo nome', async () => {
        expect(await provedor.provideDefinition(criarDocumento(), posicaoDe(7, 'texto'), {})).toBeUndefined();
    });
});
