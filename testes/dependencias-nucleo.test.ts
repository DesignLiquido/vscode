import { describe, it, expect } from '@jest/globals';
import * as fs from 'fs';
import * as path from 'path';

/**
 * A extensão, o `delegua-lsp` e os dialetos precisam usar uma única cópia do
 * núcleo de Delégua, na versão fixada em `resolutions`: com cópias diferentes,
 * verificações por `instanceof` falham e a análise diverge do LSP.
 */
describe('dependência do núcleo de Delégua', () => {
    const raiz = path.join(__dirname, '..');
    const pacote = JSON.parse(fs.readFileSync(path.join(raiz, 'package.json'), 'utf8'));
    const nucleo = '@designliquido/delegua';

    function caminhoNucleoVistoPor(nomePacote: string): string {
        const diretorioPacote = path.dirname(require.resolve(`${nomePacote}/package.json`, { paths: [raiz] }));
        return fs.realpathSync(require.resolve(`${nucleo}/package.json`, { paths: [diretorioPacote] }));
    }

    it('fixa em resolutions a mesma versão declarada nas dependências', () => {
        const versaoFixada = pacote.resolutions?.[nucleo];
        expect(versaoFixada).toBeDefined();
        expect(pacote.dependencies[nucleo].replace(/^[\^~]/, '')).toBe(versaoFixada);
    });

    it('instala a versão fixada', () => {
        const instalado = JSON.parse(
            fs.readFileSync(require.resolve(`${nucleo}/package.json`, { paths: [raiz] }), 'utf8')
        );
        expect(instalado.version).toBe(pacote.resolutions[nucleo]);
    });

    it.each([
        '@designliquido/delegua-lsp',
        '@designliquido/birl',
        '@designliquido/mapler',
        '@designliquido/portugol-studio',
        '@designliquido/potigol',
        '@designliquido/visualg',
    ])('%s usa a mesma cópia do núcleo que a extensão', (nomePacote) => {
        const daExtensao = fs.realpathSync(require.resolve(`${nucleo}/package.json`, { paths: [raiz] }));
        expect(caminhoNucleoVistoPor(nomePacote)).toBe(daExtensao);
    });
});
