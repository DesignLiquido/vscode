// @ts-nocheck - Mock do VSCode simplificado
import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

/**
 * Integração da análise de código com o núcleo real de Delégua (sem simular
 * lexador, avaliador sintático nem analisador semântico). Apenas a API do
 * VSCode é simulada, com leitura de arquivos pelo Node.
 */
jest.mock('vscode', () => {
    const fsNode = require('fs');
    const pathNode = require('path');
    const barraInvertida = String.fromCharCode(92);
    const normalizar = (caminho: string) => caminho.split(barraInvertida).join('/');

    class Uri {
        fsPath: string;
        path: string;
        scheme = 'file';
        constructor(caminho: string) {
            this.fsPath = pathNode.resolve(caminho);
            this.path = '/' + normalizar(this.fsPath).replace(/^\//, '');
        }
        static file(caminho: string) { return new Uri(caminho); }
        // `file:///tmp/x` → `/tmp/x`; `file:///C:/x` → `C:/x`.
        static parse(texto: string) { return new Uri(decodeURIComponent(texto.replace(/^file:\/\//, '').replace(/^\/(?=[A-Za-z]:)/, ''))); }
        static joinPath(base: Uri, ...partes: string[]) { return new Uri(pathNode.join(base.fsPath, ...partes)); }
        with(mudancas: { path?: string }) {
            return mudancas?.path ? new Uri(mudancas.path.replace(/^\/([a-zA-Z]:)/, '$1')) : this;
        }
        toString() { return 'file:///' + normalizar(this.fsPath).replace(/^\//, ''); }
    }

    class Range {
        start: any;
        end: any;
        constructor(linhaInicio: number, colunaInicio: number, linhaFim: number, colunaFim: number) {
            this.start = { line: linhaInicio, character: colunaInicio };
            this.end = { line: linhaFim, character: colunaFim };
        }
    }

    class Diagnostic {
        code?: string;
        tags?: number[];
        source?: string;
        constructor(public range: any, public message: string, public severity: number) {}
    }

    return {
        Uri,
        Range,
        Diagnostic,
        DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2, Hint: 3 },
        DiagnosticTag: { Unnecessary: 1, Deprecated: 2 },
        FileType: { File: 1, Directory: 2 },
        workspace: {

            getConfiguration: () => ({ get: () => undefined }),
            workspaceFolders: [],
            textDocuments: [],
            getWorkspaceFolder: () => undefined,
            fs: {
                readFile: async (uri: Uri) => fsNode.readFileSync(uri.fsPath),
                stat: async (uri: Uri) => ({ type: fsNode.statSync(uri.fsPath).isDirectory() ? 2 : 1 }),
                readDirectory: async (uri: Uri) =>
                    fsNode.readdirSync(uri.fsPath, { withFileTypes: true }).map((e: any) => [e.name, e.isDirectory() ? 2 : 1]),
            },
        },
    };
}, { virtual: true });

import * as vscode from 'vscode';
import { executarAnalises } from '../../fontes/analise-codigo';

const semProjetoLiquido = async () => undefined;

let diretorio: string;

function escrever(nome: string, linhas: string[]): string {
    const caminho = path.join(diretorio, nome);
    fs.writeFileSync(caminho, linhas.join('\n'));
    return caminho;
}

async function analisar(caminho: string): Promise<any[]> {
    const texto = fs.readFileSync(caminho, 'utf8');
    const linhas = texto.split('\n');
    const documento: any = {
        uri: vscode.Uri.file(caminho),
        fileName: caminho,
        languageId: 'delegua',
        version: 1,
        getText: () => texto,
        lineCount: linhas.length,
        lineAt: (n: number) => ({ text: linhas[n] ?? '' }),
    };
    const publicados = new Map<string, any[]>();
    const colecao: any = { set: (uri: any, diagnosticos: any[]) => publicados.set(uri.toString(), diagnosticos) };
    await executarAnalises(documento, colecao, semProjetoLiquido);
    return publicados.get(documento.uri.toString()) ?? [];
}

describe('análise de código com o núcleo real', () => {
    beforeAll(() => {
        diretorio = fs.mkdtempSync(path.join(os.tmpdir(), 'delegua-integracao-'));
        escrever('modulo.delegua', [
            'classe ErroModulo herda Excecao {',
            '    construtor(mensagem: texto) {',
            '        super.construtor(mensagem)',
            '    }',
            '}',
            '',
            'funcao dobro(x: inteiro): inteiro {',
            '    retorna x * 2',
            '}',
            '',
            'funcao saudacao(nome: texto): texto {',
            '    retorna "olá, " + nome',
            '}',
        ]);
    });

    afterAll(() => {
        fs.rmSync(diretorio, { recursive: true, force: true });
    });

    it('resolve importações sem extensão e reconhece Excecao como superclasse', async () => {
        const caminho = escrever('principal.delegua', [
            'importar { dobro, saudacao } de "./modulo"',
            'importar { ErroModulo } de "./modulo"',
            '',
            'classe ErroPrincipal herda Excecao {',
            '    construtor(mensagem: texto) {',
            '        super.construtor(mensagem)',
            '    }',
            '}',
            '',
            'escreva(dobro(2))',
            'escreva(saudacao("Delégua"))',
            'falhar ErroModulo("teste")',
        ]);

        const diagnosticos = await analisar(caminho);
        const erros = diagnosticos.filter((d) => d.severity === vscode.DiagnosticSeverity.Error);
        expect(erros.map((d) => `${d.range.start.line + 1}: ${d.message}`)).toEqual([]);
    });

    it('publica variável não usada como aviso desnecessário, não como erro', async () => {
        const caminho = escrever('nao-usada.delegua', ['var naoUsada = 1']);

        const diagnosticos = await analisar(caminho);
        const naoUsada = diagnosticos.find((d) => d.message.includes("'naoUsada'"));
        expect(naoUsada).toBeDefined();
        expect(naoUsada.severity).toBe(vscode.DiagnosticSeverity.Warning);
        expect(naoUsada.tags).toEqual([vscode.DiagnosticTag.Unnecessary]);
    });

    it('mostra o erro de importação inexistente na linha da importação, sem cascata', async () => {
        const caminho = escrever('importacao-quebrada.delegua', [
            'importar { algo } de "./nao-existe"',
            'importar { dobro } de "./modulo"',
            'escreva(dobro(2))',
        ]);

        const diagnosticos = await analisar(caminho);
        expect(diagnosticos.map((d) => d.range.start.line)).toEqual([0]);
        expect(diagnosticos[0].message).toContain('./nao-existe');
        expect(diagnosticos[0].severity).toBe(vscode.DiagnosticSeverity.Error);
    });

    it('trata nome sem pacote da Pacoteca como biblioteca, sem erro', async () => {
        const caminho = escrever('biblioteca.delegua', [
            'importar { analisar } de "json"',
            'escreva(analisar("{}"))',
        ]);

        const diagnosticos = await analisar(caminho);
        const erros = diagnosticos.filter((d) => d.severity === vscode.DiagnosticSeverity.Error);
        expect(erros.map((d) => `${d.range.start.line + 1}: ${d.message}`)).toEqual([]);
    });

    it('aceita interface importada em implementa', async () => {
        escrever('fala.delegua', ['interface Fala {', '    falar(): texto', '}']);
        const caminho = escrever('gato.delegua', [
            'importar { Fala } de "./fala"',
            'classe Gato implementa Fala {',
            '    falar(): texto { retorna "miau" }',
            '}',
            'escreva(Gato().falar())',
        ]);

        const diagnosticos = await analisar(caminho);
        const erros = diagnosticos.filter((d) => d.severity === vscode.DiagnosticSeverity.Error);
        expect(erros.map((d) => `${d.range.start.line + 1}: ${d.message}`)).toEqual([]);
    });
});
