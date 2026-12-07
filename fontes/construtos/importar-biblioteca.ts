import { ConstrutoInterface } from '@designliquido/delegua/interfaces/construtos/construto-interface';
import type { ModuloBibliotecaInterface } from '@designliquido/delegua-lsp/definicoes-modulos/leitor';

export class ImportarBiblioteca implements ConstrutoInterface {
    linha: number;
    hashArquivo: number;
    nomeBiblioteca: string;
    /**
     * Tipo informado ao avaliador sintático do núcleo, que não identifica
     * construtos pelo nome da classe (nomes mudam ao empacotar o código).
     */
    tipo = 'módulo';
    /** Definições publicadas pela realização de maior precedência, quando houver. */
    bibliotecaImportada?: ModuloBibliotecaInterface;

    constructor(
        hashArquivo: number,
        linha: number,
        nomeBiblioteca: string
    ) {
        this.linha = linha;
        this.hashArquivo = hashArquivo;
        this.nomeBiblioteca = nomeBiblioteca;
    }

    async aceitar(visitante: any): Promise<any> {
        return visitante.visitarConstrutoImportarBiblioteca(this);
    }

    paraTexto(): string {
        return `<importar-biblioteca />`;
    }

    paraTextoSaida(): string {
        throw new Error("Método não implementado.");
    }
}
