/**
 * BASE DE HECHOS (memoria de trabajo)
 * ===================================
 *
 * Componente 2 de 4 del sistema experto.
 *
 * Guarda lo que se sabe del CASO concreto que se está diagnosticando:
 *
 *   - hechos observados -> lo que el técnico seleccionó en la interfaz
 *   - hechos deducidos  -> lo que el motor infirió a partir de ellos
 *
 * Cada hecho es un par `atributo = valor` con un factor de certeza (CF) en
 * el rango [-1, 1]:
 *
 *    +1.0  certeza total de que el hecho es verdadero
 *     0.0  ninguna evidencia
 *    -1.0  certeza total de que el hecho es falso
 *
 * Un mismo hecho puede recibir evidencia de varias fuentes. Cada fuente guarda
 * su aporte POR SEPARADO y el CF final se obtiene combinándolos. Guardar los
 * aportes en vez de acumular un único número tiene dos consecuencias clave:
 *
 *   1. Recalcular es IDEMPOTENTE: si una regla vuelve a dispararse en otro
 *      ciclo, reemplaza su propio aporte en lugar de sumarlo de nuevo e
 *      inflar artificialmente la certeza.
 *   2. Permite EXPLICAR: siempre se sabe qué regla aportó cuánto a cada hecho.
 */

export const ORIGEN_USUARIO = 'usuario';
export const EPSILON = 1e-4;

/**
 * Combina dos factores de certeza sobre un mismo hecho (fórmula de MYCIN).
 *
 * Es conmutativa y asociativa: el orden en que llega la evidencia no altera
 * el resultado. Y el valor nunca se escapa del rango [-1, 1].
 */
export function combinarCf(a: number, b: number): number {
  if (a > 0 && b > 0) return a + b * (1 - a);
  if (a < 0 && b < 0) return a + b * (1 + a);
  const denominador = 1 - Math.min(Math.abs(a), Math.abs(b));
  return denominador === 0 ? 0 : (a + b) / denominador;
}

export function claveHecho(atributo: string, valor: string): string {
  return `${atributo}=${valor}`;
}

export interface Hecho {
  readonly atributo: string;
  readonly valor: string;
  readonly cf: number;
  readonly origenes: readonly string[];
  /** true si ninguna fuente fue el usuario: el hecho lo dedujo el motor. */
  readonly deducido: boolean;
}

export class BaseHechos {
  /** atributo -> valor -> (origen -> cf aportado) */
  private readonly aportes = new Map<string, Map<string, Map<string, number>>>();

  // -- escritura ----------------------------------------------------------- //

  /** Registra un hecho observado directamente por el usuario. */
  afirmar(atributo: string, valor: string, cf = 1): void {
    this.registrar(atributo, valor, cf, ORIGEN_USUARIO);
  }

  /**
   * Registra el aporte de certeza de una fuente sobre un hecho.
   *
   * Devuelve `true` si esto cambió el estado de la base. El motor usa ese
   * booleano para saber si el ciclo produjo conocimiento nuevo y debe seguir.
   */
  registrar(atributo: string, valor: string, cf: number, origen: string): boolean {
    let porValor = this.aportes.get(atributo);
    if (!porValor) {
      porValor = new Map();
      this.aportes.set(atributo, porValor);
    }

    let porOrigen = porValor.get(valor);
    if (!porOrigen) {
      porOrigen = new Map();
      porValor.set(valor, porOrigen);
    }

    const anterior = porOrigen.get(origen);
    if (anterior !== undefined && Math.abs(anterior - cf) < EPSILON) return false;

    porOrigen.set(origen, cf);
    return true;
  }

  limpiar(): void {
    this.aportes.clear();
  }

  clonar(): BaseHechos {
    const copia = new BaseHechos();
    for (const [atributo, porValor] of this.aportes) {
      for (const [valor, porOrigen] of porValor) {
        for (const [origen, cf] of porOrigen) {
          copia.registrar(atributo, valor, cf, origen);
        }
      }
    }
    return copia;
  }

  // -- lectura ------------------------------------------------------------- //

  /** CF resultante de combinar todos los aportes sobre el hecho. */
  cf(atributo: string, valor: string): number {
    const porOrigen = this.aportes.get(atributo)?.get(valor);
    if (!porOrigen || porOrigen.size === 0) return 0;

    // Orden fijo de combinación => resultado siempre reproducible.
    let resultado = 0;
    for (const origen of [...porOrigen.keys()].sort()) {
      resultado = combinarCf(resultado, porOrigen.get(origen) as number);
    }
    return resultado;
  }

  /** El valor con mayor CF entre los dados. Sirve al operador `en`. */
  cfMaximo(atributo: string, valores: readonly string[]): { valor: string; cf: number } | null {
    let mejor: { valor: string; cf: number } | null = null;
    for (const valor of valores) {
      const cf = this.cf(atributo, valor);
      if (!mejor || cf > mejor.cf) mejor = { valor, cf };
    }
    return mejor;
  }

  origenes(atributo: string, valor: string): readonly string[] {
    const porOrigen = this.aportes.get(atributo)?.get(valor);
    return porOrigen ? [...porOrigen.keys()].sort() : [];
  }

  aporteDe(atributo: string, valor: string, origen: string): number | undefined {
    return this.aportes.get(atributo)?.get(valor)?.get(origen);
  }

  fueObservado(atributo: string, valor: string): boolean {
    return this.aporteDe(atributo, valor, ORIGEN_USUARIO) !== undefined;
  }

  /** Todos los hechos con CF significativo, ordenados de mayor a menor certeza. */
  hechos(atributo?: string): readonly Hecho[] {
    const encontrados: Hecho[] = [];

    for (const [attr, porValor] of this.aportes) {
      if (atributo !== undefined && attr !== atributo) continue;
      for (const [valor, porOrigen] of porValor) {
        const cf = this.cf(attr, valor);
        if (Math.abs(cf) < EPSILON) continue;
        const origenes = [...porOrigen.keys()].sort();
        encontrados.push({
          atributo: attr,
          valor,
          cf,
          origenes,
          deducido: !origenes.includes(ORIGEN_USUARIO),
        });
      }
    }

    return encontrados.sort(
      (a, b) => b.cf - a.cf || claveHecho(a.atributo, a.valor).localeCompare(claveHecho(b.atributo, b.valor)),
    );
  }

  observados(): readonly Hecho[] {
    return this.hechos().filter((h) => !h.deducido);
  }

  deducidos(): readonly Hecho[] {
    return this.hechos().filter((h) => h.deducido);
  }

  get tamano(): number {
    return this.hechos().length;
  }
}
