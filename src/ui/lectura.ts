/**
 * INTERFAZ — panel de lectura
 * ===========================
 *
 * Componente 4 de 4 (salida).
 *
 * Presenta lo que dedujo el motor en tres vistas, ordenadas de conclusión a
 * evidencia, que es como se lee un diagnóstico y no al revés:
 *
 *   Hipótesis    qué falla puede ser, ordenado por certeza
 *   Inferencia   qué reglas se dispararon, ciclo por ciclo
 *   Hechos       qué se observó y qué se dedujo a partir de eso
 *
 * Cada hipótesis trae su cadena de razonamiento desplegable. Un diagnóstico sin
 * explicación no es conocimiento, es fe: el técnico tiene que poder auditar el
 * porqué y decidir si está de acuerdo.
 */

import type { BaseConocimiento } from '../nucleo/baseConocimiento';
import type {
  DiagnosticoPuntuado,
  Disparo,
  MotorInferencia,
  NodoExplicacion,
  Resultado,
} from '../nucleo/motorInferencia';
import type { Hecho } from '../nucleo/baseHechos';
import { el, formatoCf, vaciar } from './dom';
import { construirGrafo } from './grafo';
import { chipSeveridad, medidor } from './medidor';

type Vista = 'hipotesis' | 'cadena' | 'inferencia' | 'hechos';

export class Lectura {
  readonly elemento: HTMLElement;

  private readonly cuerpo: HTMLElement;
  private resultado: Resultado | null = null;
  private vista: Vista = 'hipotesis';

  constructor(
    private readonly kb: BaseConocimiento,
    private readonly motor: MotorInferencia,
  ) {
    this.cuerpo = el('div', { clase: 'panel__cuerpo' });
    this.elemento = el('section', { clase: 'panel panel--lectura' }, [
      el('header', { clase: 'panel__cabecera' }, [
        el('span', { clase: 'panel__indice', texto: '02' }),
        el('h2', { clase: 'panel__titulo', texto: 'Lectura' }),
        el('p', { clase: 'panel__nota', texto: 'Encadenamiento hacia adelante' }),
      ]),
      this.cuerpo,
    ]);
    this.mostrarReposo();
  }

  // -- ciclo de vida --------------------------------------------------------- //

  mostrar(resultado: Resultado): void {
    this.resultado = resultado;
    this.vista = 'hipotesis';
    this.pintar();
    this.cuerpo.scrollTop = 0;
  }

  reiniciar(): void {
    this.resultado = null;
    this.mostrarReposo();
  }

  private mostrarReposo(): void {
    vaciar(this.cuerpo);
    this.cuerpo.append(
      el('div', { clase: 'reposo' }, [
        el('div', { clase: 'reposo__medidor' }, [medidor(0, true)]),
        el('div', { clase: 'reposo__titulo', texto: 'Sin lectura' }),
        el('p', {
          clase: 'reposo__texto',
          texto:
            'Marcá los síntomas que observaste en el panel de observación y ejecutá el diagnóstico. Cuantos más datos verificados, más estrecha la conclusión.',
        }),
      ]),
    );
  }

  private pintar(): void {
    const resultado = this.resultado;
    if (!resultado) return;

    vaciar(this.cuerpo);

    const principal = resultado.diagnosticos[0];
    if (principal) this.cuerpo.append(this.pintarLecturaPrincipal(principal));

    this.cuerpo.append(this.pintarPestanas(resultado));

    if (this.vista === 'hipotesis') this.cuerpo.append(this.pintarHipotesis(resultado));
    else if (this.vista === 'cadena') this.cuerpo.append(construirGrafo(this.kb, resultado));
    else if (this.vista === 'inferencia') this.cuerpo.append(this.pintarInferencia(resultado));
    else this.cuerpo.append(this.pintarHechos(resultado));
  }

  // -- lectura principal ----------------------------------------------------- //

  private pintarLecturaPrincipal(principal: DiagnosticoPuntuado): HTMLElement {
    const { diagnostico, porcentaje, nivel } = principal;

    return el('section', { clase: 'lectura' }, [
      el('div', { clase: 'lectura__eyebrow', texto: 'Conclusión principal' }),
      el('div', { clase: 'lectura__fila' }, [
        el('h3', { clase: 'lectura__nombre', texto: diagnostico.nombre }),
        el('div', { clase: 'lectura__cifra' }, [
          el('div', { clase: 'lectura__valor' }, [
            document.createTextNode(String(porcentaje)),
            el('span', { texto: '%' }),
          ]),
          el('div', { clase: 'lectura__nivel', texto: nivel }),
        ]),
      ]),
      medidor(porcentaje),
      el('div', { clase: 'lectura__pie' }, [
        chipSeveridad(diagnostico.severidad),
        el('span', { texto: diagnostico.descripcion }),
      ]),
    ]);
  }

  // -- pestañas -------------------------------------------------------------- //

  private pintarPestanas(resultado: Resultado): HTMLElement {
    const reglas = new Set(resultado.traza.map((d) => d.reglaId)).size;
    const definiciones: ReadonlyArray<[Vista, string, number]> = [
      ['hipotesis', 'Hipótesis', resultado.diagnosticos.length],
      ['cadena', 'Cadena', reglas],
      ['inferencia', 'Inferencia', resultado.traza.length],
      ['hechos', 'Hechos', resultado.hechos.tamano],
    ];

    const barra = el('div', { clase: 'pestanas', attrs: { role: 'tablist' } });

    for (const [clave, titulo, cuenta] of definiciones) {
      const boton = el(
        'button',
        {
          clase: 'pestana',
          attrs: {
            type: 'button',
            role: 'tab',
            'aria-selected': String(this.vista === clave),
          },
        },
        [
          document.createTextNode(titulo),
          el('span', { clase: 'pestana__cuenta', texto: String(cuenta) }),
        ],
      );
      boton.addEventListener('click', () => {
        this.vista = clave;
        this.pintar();
      });
      barra.append(boton);
    }

    return barra;
  }

  // -- vista: hipótesis ------------------------------------------------------- //

  private pintarHipotesis(resultado: Resultado): HTMLElement {
    const contenedor = el('div', {});

    if (resultado.diagnosticos.length === 0) {
      contenedor.append(
        el('div', { clase: 'reposo' }, [
          el('div', { clase: 'reposo__titulo', texto: 'Ninguna hipótesis alcanzó el umbral' }),
          el('p', {
            clase: 'reposo__texto',
            texto:
              'Los síntomas marcados no activan ninguna regla con certeza suficiente. Verificá más puntos del equipo —beeps, LED de la placa, temperatura— y volvé a ejecutar.',
          }),
        ]),
      );
      return contenedor;
    }

    resultado.diagnosticos.forEach((puntuado, indice) => {
      contenedor.append(this.pintarHipotesis1(resultado, puntuado, indice + 1));
    });

    if (resultado.descartados.length > 0) {
      const detalle = el('details', { clase: 'descartadas' }, [
        el('summary', {
          texto: `${resultado.descartados.length} hipótesis descartadas por certeza insuficiente`,
        }),
      ]);
      for (const descartado of resultado.descartados) {
        detalle.append(
          el('div', { clase: 'descartada' }, [
            el('span', { texto: descartado.diagnostico.nombre }),
            el('span', { clase: 'descartada__cf', texto: formatoCf(descartado.cf) }),
          ]),
        );
      }
      contenedor.append(detalle);
    }

    return contenedor;
  }

  private pintarHipotesis1(
    resultado: Resultado,
    puntuado: DiagnosticoPuntuado,
    rango: number,
  ): HTMLElement {
    const { diagnostico, porcentaje, nivel } = puntuado;

    const tarjeta = el('article', { clase: 'hipotesis' }, [
      el('div', { clase: 'hipotesis__encabezado' }, [
        el('span', { clase: 'hipotesis__rango', texto: String(rango).padStart(2, '0') }),
        el('h4', { clase: 'hipotesis__nombre', texto: diagnostico.nombre }),
        el('span', { clase: 'hipotesis__valor', texto: `${porcentaje}%` }),
      ]),
      medidor(porcentaje, rango > 1),
      el('div', { clase: 'hipotesis__meta' }, [
        chipSeveridad(diagnostico.severidad),
        el('span', { clase: 'cf', texto: `${nivel} · CF ${formatoCf(puntuado.cf)}` }),
      ]),
      el('p', { clase: 'hipotesis__descripcion', texto: diagnostico.descripcion }),
    ]);

    if (diagnostico.acciones.length > 0) {
      const pasos = el('ol', { clase: 'pasos' });
      for (const accion of diagnostico.acciones) {
        pasos.append(el('li', {}, [el('span', { texto: accion })]));
      }
      tarjeta.append(el('div', { clase: 'rotulo', texto: 'Comprobaciones en orden' }), pasos);
    }

    const arbol = this.motor.explicar(resultado, 'falla', diagnostico.id);
    if (arbol) {
      tarjeta.append(
        el('details', { clase: 'porque' }, [
          el('summary', { texto: 'Por qué el sistema concluyó esto' }),
          el('div', { clase: 'arbol' }, [this.pintarNodo(arbol)]),
        ]),
      );
    }

    return tarjeta;
  }

  // -- árbol de razonamiento -------------------------------------------------- //

  private pintarNodo(nodo: NodoExplicacion): HTMLElement {
    const contenedor = el('div', { clase: 'nodo' }, [
      el('div', { clase: 'nodo__conclusion' }, [
        el('span', { texto: nodo.etiqueta }),
        el('span', { clase: 'cf', texto: formatoCf(nodo.cf) }),
      ]),
    ]);

    if (nodo.repetido) {
      contenedor.append(el('div', { clase: 'cf', texto: 'ya desarrollado más arriba' }));
      return contenedor;
    }

    for (const soporte of nodo.soportes) {
      const bloque = el('div', { clase: 'soporte' }, [
        el('div', { clase: 'soporte__regla' }, [
          el('span', { clase: 'etiqueta-regla', texto: soporte.reglaId }),
          el('span', { clase: 'soporte__descripcion', texto: soporte.descripcion }),
        ]),
        el('div', {
          clase: 'soporte__calculo',
          texto:
            `CF regla ${formatoCf(soporte.cfRegla)} × premisas ${soporte.cfPremisas.toFixed(2)} ` +
            `= aporte ${formatoCf(soporte.cfAportado)}`,
        }),
      ]);

      const premisas = el('ul', { clase: 'premisas' });
      for (const premisa of soporte.premisas) {
        const fila = el('li', { clase: 'premisa' }, [
          el('span', { clase: 'premisa__si', texto: 'SI' }),
          el('span', { texto: premisa.etiqueta }),
          el('span', {
            clase: `marca-origen marca-origen--${premisa.origen}`,
            texto: premisa.origen,
          }),
          el('span', { clase: 'cf', texto: ` ${premisa.cf.toFixed(2)}` }),
        ]);
        if (premisa.subarbol) fila.append(this.pintarNodo(premisa.subarbol));
        premisas.append(fila);
      }

      bloque.append(premisas);
      contenedor.append(bloque);
    }

    return contenedor;
  }

  // -- vista: inferencia ------------------------------------------------------ //

  private pintarInferencia(resultado: Resultado): HTMLElement {
    const contenedor = el('div', {});

    if (resultado.traza.length === 0) {
      contenedor.append(
        el('div', { clase: 'reposo' }, [
          el('div', { clase: 'reposo__titulo', texto: 'Ninguna regla se activó' }),
          el('p', {
            clase: 'reposo__texto',
            texto: 'Los síntomas marcados no cumplen las premisas de ninguna regla de la base.',
          }),
        ]),
      );
      return contenedor;
    }

    const porCiclo = new Map<number, Disparo[]>();
    for (const disparo of resultado.traza) {
      const lista = porCiclo.get(disparo.ciclo);
      if (lista) lista.push(disparo);
      else porCiclo.set(disparo.ciclo, [disparo]);
    }

    for (const [ciclo, disparos] of [...porCiclo.entries()].sort((a, b) => a[0] - b[0])) {
      contenedor.append(
        el('div', {
          clase: 'ciclo',
          texto: `Ciclo ${ciclo} · ${disparos.length} ${disparos.length === 1 ? 'regla activada' : 'reglas activadas'}`,
        }),
      );

      for (const disparo of disparos) {
        contenedor.append(
          el('div', { clase: 'disparo' }, [
            el('span', { clase: 'etiqueta-regla', texto: disparo.reglaId }),
            el('span', { clase: 'disparo__texto' }, [
              document.createTextNode(disparo.descripcion),
              el('span', {
                clase: 'disparo__salida',
                texto: `⇒ ${disparo.conclusionAtributo} = ${disparo.conclusionValor}`,
              }),
            ]),
            el('span', {
              clase: `disparo__cf${disparo.cfAportado < 0 ? ' disparo__cf--contra' : ''}`,
              texto: formatoCf(disparo.cfAportado),
            }),
          ]),
        );
      }
    }

    contenedor.append(
      el('p', {
        clase: 'reposo__texto',
        texto: `El motor alcanzó el punto fijo en ${resultado.ciclos} ${resultado.ciclos === 1 ? 'ciclo' : 'ciclos'}: a partir de ahí ninguna regla aportaba información nueva.`,
      }),
    );

    return contenedor;
  }

  // -- vista: hechos ---------------------------------------------------------- //

  private pintarHechos(resultado: Resultado): HTMLElement {
    const contenedor = el('div', {});
    const observados = resultado.hechos.observados();
    const deducidos = resultado.hechos.deducidos().filter((h) => h.atributo !== 'falla');
    const fallas = resultado.hechos.hechos('falla');

    contenedor.append(
      this.pintarGrupo('Observados', 'lo que marcó el técnico', observados),
      this.pintarGrupo('Deducidos', 'lo que infirió el motor', deducidos),
      this.pintarGrupo('Fallas concluidas', 'incluye las de certeza baja', fallas),
    );

    return contenedor;
  }

  private pintarGrupo(titulo: string, nota: string, hechos: readonly Hecho[]): HTMLElement {
    const grupo = el('section', { clase: 'grupo' }, [
      el('div', { clase: 'grupo__titulo' }, [
        document.createTextNode(titulo),
        el('span', { clase: 'grupo__nota', texto: nota }),
      ]),
    ]);

    if (hechos.length === 0) {
      grupo.append(el('p', { clase: 'cf', texto: 'ninguno' }));
      return grupo;
    }

    for (const hecho of hechos) {
      grupo.append(
        el('div', { clase: 'hecho' }, [
          el('span', {}, [
            document.createTextNode(this.kb.etiqueta(hecho.atributo, hecho.valor)),
            el('span', { clase: 'hecho__clave', texto: `${hecho.atributo} = ${hecho.valor}` }),
          ]),
          el('span', { clase: 'hecho__cf', texto: formatoCf(hecho.cf) }),
        ]),
      );
    }

    return grupo;
  }
}
