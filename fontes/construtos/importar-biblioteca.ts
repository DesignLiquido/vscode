import { ConstrutoInterface } from '@designliquido/delegua/interfaces/construtos/construto-interface';

export class ImportarBiblioteca implements ConstrutoInterface {
    linha: number;
    hashArquivo: number;
    nomeBiblioteca: string;
    /**
     * Tipo informado ao avaliador sintático do núcleo, que não identifica
     * construtos pelo nome da classe (nomes mudam ao empacotar o código).
     */
    tipo = 'módulo';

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
