import * as vscode from 'vscode';
import { LexadorPitugues } from '@designliquido/delegua/lexador';
import { AvaliadorSintaticoPitugues } from '@designliquido/delegua/avaliador-sintatico';

import { obterResultadoAnalise } from '../analise-codigo/garantia-analise';
import { declaracoesParaDicasInsercao } from './delegua-base';

export class PituguesProvedorDicasInsercao implements vscode.InlayHintsProvider {
    async provideInlayHints(documento: vscode.TextDocument, _range: vscode.Range, _token: vscode.CancellationToken): Promise<vscode.InlayHint[]> {
        try {
            const resultado = await obterResultadoAnalise(documento);
            let declaracoes = resultado?.avaliadorSintatico?.declaracoes;
            if (!declaracoes) {
                const lexador = new LexadorPitugues();
                const resultadoLexador = lexador.mapear(documento.getText().split('\n'), -1);
                const resultadoAvaliacao = await new AvaliadorSintaticoPitugues(null as any).analisar(resultadoLexador, -1);
                declaracoes = resultadoAvaliacao?.declaracoes;
            }
            return declaracoes ? declaracoesParaDicasInsercao(documento, declaracoes) : [];
        } catch {
            return [];
        }
    }
}
