// @ts-nocheck - Mock mínimo da API do VS Code
import { describe, it, expect, jest } from '@jest/globals';

jest.mock('vscode', () => {
    class Range {
        constructor(public inicio: any, public fim: any) {}
    }
    return {
        Range,
        Position: class {
            constructor(public line: number, public character: number) {}
        },
        DocumentSymbol: class {
            constructor(public name: string, public detail: string, public kind: number, public range: any, public selectionRange: any) {}
        },
        SymbolKind: { Module: 1, Variable: 12 },
    };
}, { virtual: true });

import { FolesProvedorSimbolosDocumento } from '../../fontes/simbolos-documento/foles';
import { BlocoDeclaracao, DeclaracaoVariavel } from '@designliquido/foles/declaracoes';

function criarDocumento(linhas: string[]): any {
    return {
        getText: () => linhas.join('\n'),
        lineCount: linhas.length,
        lineAt: (linha: number) => ({ text: linhas[linha] ?? '', range: { linha } }),
    };
}

const codigo = [
    '$cor-principal: azul;',
    'corpo {',
    '    cor: $cor-principal;',
    '    margem: 0px;',
    '}',
];

/** Simula um empacotador que renomeia as classes de declarações de FolEs. */
function comClassesRenomeadas<T>(acao: () => T): T {
    const classes = [BlocoDeclaracao, DeclaracaoVariavel];
    const originais = classes.map((classe) => Object.getOwnPropertyDescriptor(classe, 'name'));
    classes.forEach((classe) => Object.defineProperty(classe, 'name', { value: `${classe.name}2`, configurable: true }));
    try {
        return acao();
    } finally {
        classes.forEach((classe, i) => Object.defineProperty(classe, 'name', originais[i]));
    }
}

describe('FolEs: símbolos do documento', () => {
    it('reconhece variáveis e blocos pela classe', () => {
        const simbolos = new FolesProvedorSimbolosDocumento().provideDocumentSymbols(criarDocumento(codigo), undefined);

        expect(simbolos.map((s) => s.name)).toContain('cor-principal');
        expect(simbolos.length).toBe(2);
    });

    it('produz os mesmos símbolos quando as classes são renomeadas por empacotadores', () => {
        const provedor = new FolesProvedorSimbolosDocumento();
        const antes = provedor.provideDocumentSymbols(criarDocumento(codigo), undefined).map((s) => s.name);

        const depois = comClassesRenomeadas(() =>
            provedor.provideDocumentSymbols(criarDocumento(codigo), undefined).map((s) => s.name)
        );

        expect(depois).toEqual(antes);
    });
});
