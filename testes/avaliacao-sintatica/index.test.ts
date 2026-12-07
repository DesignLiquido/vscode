// @ts-nocheck - Ignora erros de tipo nos mocks complexos
import { describe, it, expect, jest, beforeEach } from '@jest/globals';

// Mock do módulo vscode
jest.mock('vscode', () => {
    const DiagnosticSeverity = {
        Error: 0,
        Warning: 1,
        Information: 2,
        Hint: 3
    };

    class Range {
        constructor(public startLine: number, public startChar: number, public endLine: number, public endChar: number) {
            this.start = { line: startLine, character: startChar };
            this.end = { line: endLine, character: endChar };
        }
        start: any;
        end: any;
    }

    class Diagnostic {
        constructor(public range: any, public message: string, public severity: number) {}
        code?: any;
        source?: string;
    }

    return {
        DiagnosticSeverity,
        Diagnostic,
        Range
    };
}, { virtual: true });

function criarDocumento(linhas: string[]): any {
    return {
        getText: () => linhas.join('\n'),
        lineCount: linhas.length,
        lineAt: (n: number) => ({ text: linhas[n] ?? '' }),
    };
}

describe('avaliacao-sintatica/index', () => {
    let formatarDiagnosticosAvaliacaoSintatica: any;

    beforeEach(() => {
        jest.clearAllMocks();
        formatarDiagnosticosAvaliacaoSintatica =
            require('../../fontes/avaliacao-sintatica/index').formatarDiagnosticosAvaliacaoSintatica;
    });

    describe('formatarDiagnosticosAvaliacaoSintatica', () => {
        it('deve retornar array vazio quando não há erros', () => {
            expect(formatarDiagnosticosAvaliacaoSintatica([], criarDocumento(['escreva(1)']))).toEqual([]);
        });

        it('deve retornar array vazio para documento sem linhas', () => {
            const erros = [{ simbolo: { linha: 1 }, message: 'Esperado expressão' }];
            expect(formatarDiagnosticosAvaliacaoSintatica(erros, criarDocumento([]))).toEqual([]);
        });

        it('deve formatar um erro como erro, cobrindo a linha a partir do primeiro caractere', () => {
            const documento = criarDocumento(['    const x = ;']);
            const erros = [{ simbolo: { linha: 1 }, message: 'Esperado expressão' }];

            const [diagnostico] = formatarDiagnosticosAvaliacaoSintatica(erros, documento);

            expect(diagnostico.message).toBe('Esperado expressão');
            expect(diagnostico.severity).toBe(0);
            expect(diagnostico.source).toBe('delegua');
            expect(diagnostico.range.start).toEqual({ line: 0, character: 4 });
            expect(diagnostico.range.end).toEqual({ line: 0, character: 15 });
        });

        it('deve usar as colunas do símbolo quando informadas', () => {
            const documento = criarDocumento(['var = 10']);
            const erros = [{ simbolo: { linha: 1, colunaInicio: 5, colunaFim: 5 }, message: 'Esperado nome' }];

            const [diagnostico] = formatarDiagnosticosAvaliacaoSintatica(erros, documento);

            expect(diagnostico.range.start).toEqual({ line: 0, character: 4 });
            expect(diagnostico.range.end).toEqual({ line: 0, character: 5 });
        });

        it('deve manter a ordem e as linhas de múltiplos erros', () => {
            const documento = criarDocumento(['a', 'b', 'c']);
            const erros = [
                { simbolo: { linha: 3 }, message: 'terceiro' },
                { simbolo: { linha: 1 }, message: 'primeiro' },
                { simbolo: { linha: '2' }, message: 'segundo' },
            ];

            const resultado = formatarDiagnosticosAvaliacaoSintatica(erros, documento);

            expect(resultado.map((d) => [d.message, d.range.start.line])).toEqual([
                ['terceiro', 2],
                ['primeiro', 0],
                ['segundo', 1],
            ]);
        });

        it('deve limitar linhas além do fim do documento à última linha', () => {
            const documento = criarDocumento(['a', 'b']);
            const erros = [{ simbolo: { linha: 10 }, message: 'fim inesperado' }];

            const [diagnostico] = formatarDiagnosticosAvaliacaoSintatica(erros, documento);

            expect(diagnostico.range.start.line).toBe(1);
        });

        it('deve descartar erro sem localização quando há erro localizado', () => {
            const documento = criarDocumento(['a', 'b']);
            const erros = [
                { message: 'cascata' },
                { simbolo: { linha: 2 }, message: 'causa' },
            ];

            const resultado = formatarDiagnosticosAvaliacaoSintatica(erros, documento);

            expect(resultado.map((d) => d.message)).toEqual(['causa']);
        });

        it('deve mostrar erro sem localização no início do documento quando é o único', () => {
            const documento = criarDocumento(['a']);
            const [diagnostico] = formatarDiagnosticosAvaliacaoSintatica([{ message: 'falhou' }], documento);

            expect(diagnostico.range.start.line).toBe(0);
        });

        it('deve descartar erros de outros arquivos quando o hash do documento é informado', () => {
            const documento = criarDocumento(['a']);
            const erros = [
                { simbolo: { linha: 1, hashArquivo: 123 }, message: 'deste arquivo' },
                { simbolo: { linha: 1, hashArquivo: 456 }, message: 'de um módulo importado' },
            ];

            expect(formatarDiagnosticosAvaliacaoSintatica(erros, documento, 123).map((d) => d.message)).toEqual([
                'deste arquivo',
            ]);
            expect(formatarDiagnosticosAvaliacaoSintatica(erros, documento)).toHaveLength(2);
        });

        it('deve propagar o código de diagnóstico', () => {
            const documento = criarDocumento(['a']);
            const erros = [{ simbolo: { linha: 1 }, message: 'x', codigoDiagnostico: 'SINTATICO_X' }];

            const [diagnostico] = formatarDiagnosticosAvaliacaoSintatica(erros, documento);

            expect(diagnostico.code).toBe('SINTATICO_X');
        });

        it('deve converter mensagens que não são texto', () => {
            const documento = criarDocumento(['a']);
            const erros = [{ simbolo: { linha: 1 }, message: 42 }];

            const [diagnostico] = formatarDiagnosticosAvaliacaoSintatica(erros, documento);

            expect(diagnostico.message).toBe('42');
        });
    });
});
