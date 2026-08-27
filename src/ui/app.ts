/**
 * INTERFAZ — armazón de la aplicación
 * ===================================
 *
 * Sostiene las TRES RUTAS DE RAZONAMIENTO sobre una única base de conocimiento
 * y un único catálogo de fallas:
 *
 *   PROGRESIVA  Cuestionario completo, una sola pasada. Guiada por datos.
 *   REGRESIVA   Consulta guiada desde cero. Guiada por objetivos.
 *   HÍBRIDA     Tamizaje barato y después búsqueda dirigida.
 *
 * Cambiar de ruta no cambia el conocimiento ni las conclusiones: cambia el
 * camino para llegar a ellas y cuántas preguntas cuesta. Poder comparar eso
 * lado a lado, con las mismas reglas, es justamente lo interesante.
 */

import type { BaseConocimiento } from '../nucleo/baseConocimiento';
import { Consulta, type ModoConsulta } from '../nucleo/consulta';
import { MotorInferencia } from '../nucleo/motorInferencia';
import { MotorRegresivo } from '../nucleo/motorRegresivo';
import { el, vaciar } from './dom';
import { Formulario } from './formulario';
import { Lectura } from './lectura';
import { PanelConsulta } from './panelConsulta';
import { Seguimiento } from './seguimiento';

export type Ruta = 'progresiva' | ModoConsulta;

interface DefinicionRuta {
  readonly clave: Ruta;
  readonly nombre: string;
  readonly resumen: string;
}

const RUTAS: readonly DefinicionRuta[] = [
  {
    clave: 'progresiva',
    nombre: 'Cuestionario',
    resumen: 'Marcás todo lo que observaste y el motor razona de una sola pasada, hacia adelante.',
  },
  {
    clave: 'regresiva',
    nombre: 'Consulta guiada',
    resumen: 'Una pregunta por vez, elegida según las hipótesis que siguen vivas. Hacia atrás.',
  },
  {
    clave: 'hibrida',
    nombre: 'Híbrida',
    resumen: 'Tamizaje corto con observaciones baratas y después búsqueda dirigida sobre lo que quedó.',
  },
];

export class App {
  readonly elemento: HTMLElement;

  private readonly progresivo: MotorInferencia;
  private readonly regresivo: MotorRegresivo;
  private readonly banco: HTMLElement;
  private readonly resumen: HTMLElement;

  private ruta: Ruta = 'progresiva';

  constructor(private readonly kb: BaseConocimiento) {
    this.progresivo = new MotorInferencia(kb);
    this.regresivo = new MotorRegresivo(kb);
    this.banco = el('main', { clase: 'banco' });
    this.resumen = el('p', { clase: 'rutas__resumen' });

    this.elemento = el('div', { clase: 'contenido' }, [this.construirSelector(), this.banco]);
    this.montar();
  }

  // -- selector de ruta -------------------------------------------------------- //

  private construirSelector(): HTMLElement {
    const grupo = el('div', { clase: 'rutas__grupo', attrs: { role: 'tablist' } });

    for (const definicion of RUTAS) {
      const boton = el('button', {
        clase: 'ruta',
        texto: definicion.nombre,
        attrs: {
          type: 'button',
          role: 'tab',
          'aria-selected': String(this.ruta === definicion.clave),
        },
        dataset: { ruta: definicion.clave },
      });
      boton.addEventListener('click', () => this.cambiarRuta(definicion.clave));
      grupo.append(boton);
    }

    return el('div', { clase: 'rutas' }, [
      el('span', { clase: 'rutas__rotulo', texto: 'Estrategia de razonamiento' }),
      grupo,
      this.resumen,
    ]);
  }

  private cambiarRuta(ruta: Ruta): void {
    if (this.ruta === ruta) return;
    this.ruta = ruta;
    for (const boton of this.elemento.querySelectorAll<HTMLElement>('.ruta')) {
      boton.setAttribute('aria-selected', String(boton.dataset['ruta'] === ruta));
    }
    this.montar();
  }

  // -- montaje ----------------------------------------------------------------- //

  private montar(): void {
    const definicion = RUTAS.find((r) => r.clave === this.ruta);
    this.resumen.textContent = definicion?.resumen ?? '';
    vaciar(this.banco);

    if (this.ruta === 'progresiva') this.montarProgresiva();
    else this.montarConsulta(this.ruta);
  }

  private montarProgresiva(): void {
    const lectura = new Lectura(this.kb, this.progresivo);
    const formulario = new Formulario({
      kb: this.kb,
      alDiagnosticar: (hechos) => lectura.mostrar(this.progresivo.inferir(hechos)),
      alLimpiar: () => lectura.reiniciar(),
    });
    this.banco.append(formulario.elemento, lectura.elemento);
  }

  private montarConsulta(modo: ModoConsulta): void {
    const consulta = new Consulta(this.kb, this.regresivo, this.progresivo, modo);

    const seguimiento = new Seguimiento();
    const lectura = new Lectura(this.kb, this.progresivo);

    const derecha = el('div', { clase: 'columna' }, [seguimiento.elemento]);

    const refrescar = (): void => {
      panel.refrescar();
      vaciar(derecha);

      // Mientras la consulta está abierta se ve la agenda de hipótesis; al
      // cerrarse, la misma lectura completa que produce la ruta progresiva.
      if (consulta.terminada) {
        lectura.mostrar(consulta.resultado());
        derecha.append(lectura.elemento);
      } else {
        seguimiento.mostrar(consulta.hipotesis(), consulta.respuestas.length);
        derecha.append(seguimiento.elemento);
      }
    };

    const panel = new PanelConsulta({
      consulta,
      alResponder: refrescar,
      alReiniciar: () => {
        consulta.reiniciar();
        refrescar();
      },
    });

    this.banco.append(panel.elemento, derecha);
    refrescar();
  }
}
