import * as vscode from 'vscode';
import { Lexador } from '@designliquido/delegua/lexador';
import { AvaliadorSintatico } from '@designliquido/delegua/avaliador-sintatico';

import { obterResultadoAnalise } from '../analise-codigo/garantia-analise';
import { declaracoesParaDicasInsercao } from './delegua-base';

export class DeleguaProvedorDicasInsercao implements vscode.InlayHintsProvider {
    async provideInlayHints(documento: vscode.TextDocument, _range: vscode.Range, _token: vscode.CancellationToken): Promise<vscode.InlayHint[]> {
        try {
            // O resultado da análise resolve importações: tipos vindos de outros arquivos e bibliotecas.
            const resultado = await obterResultadoAnalise(documento);
            let declaracoes = resultado?.avaliadorSintatico?.declaracoes;
            if (!declaracoes) {
                const lexador = new Lexador();
                const resultadoLexador = lexador.mapear(documento.getText().split('\n').map((linha) => linha + '\0'), -1);
                const resultadoAvaliacao = await new AvaliadorSintatico().analisar(resultadoLexador, -1);
                declaracoes = resultadoAvaliacao?.declaracoes;
            }
            return declaracoes ? declaracoesParaDicasInsercao(documento, declaracoes) : [];
        } catch {
            return [];
        }
    }
}
