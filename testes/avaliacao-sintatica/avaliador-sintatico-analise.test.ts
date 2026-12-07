import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import * as caminhoPosix from 'path/posix';

jest.mock('vscode', () => ({
    DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2, Hint: 3 },
    Diagnostic: class {
        constructor(public range: any, public message: string, public severity: any) {}
    },
    Range: class {
        constructor(public a: number, public b: number, public c: number, public d: number) {}
    },
    Uri: { file: (caminho: string) => ({ fsPath: caminho, toString: () => `file://${caminho}` }) },
}), { virtual: true });

import { AnalisadorSemantico } from '@designliquido/delegua/analisador-semantico';
import { Lexador } from '@designliquido/delegua/lexador';
import {
    criarContextoImportacao,
    limparCacheModulos,
} from '@designliquido/delegua-lsp/analise/avaliador-sintatico-com-importacao';

import { AvaliadorSintaticoAnalise } from '../../fontes/avaliacao-sintatica/avaliador-sintatico-analise';

/** Ambiente em memória, com caminhos POSIX. */
function criarAmbiente(arquivos: Record<string, string>): any {
    return {
        sistemaArquivos: {
            async lerArquivoTexto(caminho: string) {
                return arquivos[caminho];
            },
            async listarDiretorio() {
                return [];
            },
        },
        caminhos: {
            juntar: (...partes: string[]) => caminhoPosix.join(...partes),
            dirname: (caminho: string) => caminhoPosix.dirname(caminho),
            resolver: (base: string, relativo: string) => caminhoPosix.resolve(base, relativo),
            normalizar: (caminho: string) => caminhoPosix.normalize(caminho),
        },
    };
}

async function analisar(avaliador: AvaliadorSintaticoAnalise, linhas: string[]) {
    const retornoLexador = new Lexador().mapear(linhas, -1);
    const retorno = await avaliador.analisar(retornoLexador, -1);
    const { diagnosticos } = await new AnalisadorSemantico().analisar(retorno.declaracoes);
    return { erros: retorno.erros.map((e: any) => e.message), diagnosticos: diagnosticos.map((d: any) => d.mensagem) };
}

describe('AvaliadorSintaticoAnalise', () => {
    beforeEach(() => {
        limparCacheModulos();
    });

    it('resolve importações de arquivos como o LSP', async () => {
        const ambiente = criarAmbiente({
            '/projeto/ponto.delegua': [
                'classe Ponto {',
                '    x: número',
                '    construtor(x: número) {',
                '        isto.x = x',
                '    }',
                '}',
            ].join('\n'),
        });
        const avaliador = new AvaliadorSintaticoAnalise(criarContextoImportacao(ambiente), '/projeto/principal.delegua');

        const { erros, diagnosticos } = await analisar(avaliador, [
            'importar { Ponto } de "./ponto"',
            'var p: Ponto = Ponto(1)',
            'escreva(p.x)',
        ]);

        expect(erros).toEqual([]);
        expect(diagnosticos).toEqual([]);
    });

    it('aponta importação de nome que o módulo não exporta', async () => {
        const ambiente = criarAmbiente({ '/projeto/vazio.delegua': 'var a = 1' });
        const avaliador = new AvaliadorSintaticoAnalise(criarContextoImportacao(ambiente), '/projeto/principal.delegua');

        const { erros } = await analisar(avaliador, ['importar { b } de "./vazio"', 'escreva(b)']);

        expect(erros.join('\n')).toContain('b');
    });

    it('em projeto Líquido, conhece liquido, requisicao, resposta e lincones', async () => {
        const avaliador = new AvaliadorSintaticoAnalise(criarContextoImportacao(criarAmbiente({})), '/projeto/rotas.delegua');
        avaliador.definirContextoLiquido(true);

        const { erros } = await analisar(avaliador, ['escreva(requisicao)', 'escreva(resposta)', 'escreva(lincones)']);

        expect(erros).toEqual([]);
    });

    it('reconhece superclasses pré-carregadas de definições de bibliotecas', async () => {
        const ambiente = criarAmbiente({
            '/bibliotecas/modelo.delegua': ['classe Modelo {', '    salvar() {', '        retorna 1', '    }', '}'].join('\n'),
        });
        const avaliador = new AvaliadorSintaticoAnalise(criarContextoImportacao(ambiente), '/projeto/usuario.delegua');
        await avaliador.preCarregarDefinicoes(['/bibliotecas/modelo.delegua']);

        const { erros } = await analisar(avaliador, ['classe Usuario herda Modelo {', '    nome: texto', '}']);

        expect(erros).toEqual([]);
        expect(Object.keys(avaliador.tiposDefinidosEmCodigo)).toEqual(expect.arrayContaining(['Modelo', 'Usuario']));
    });
});
