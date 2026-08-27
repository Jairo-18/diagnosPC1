# DiagnosPC

Sistema experto para diagnóstico de fallas en computadores. Razonamiento
simbólico puro: **sin LLM, sin modelos, sin estadística**. La misma entrada
produce siempre la misma salida, y siempre se puede reconstruir el porqué.

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # typecheck + bundle de producción
npm test           # pruebas del motor contra la base real
```

## Las cuatro partes

| Componente | Archivo | Responsabilidad |
|---|---|---|
| **1. Base de conocimiento** | [knowledge_base.json](knowledge_base.json) · [baseConocimiento.ts](src/nucleo/baseConocimiento.ts) | Qué se sabe del dominio: 11 preguntas, 48 reglas, 16 fallas. Declarativa y pasiva. |
| **2. Base de hechos** | [baseHechos.ts](src/nucleo/baseHechos.ts) | Qué se sabe del caso concreto: lo observado y lo deducido, cada cosa con su certeza. |
| **3. Motor de inferencia** | [motorInferencia.ts](src/nucleo/motorInferencia.ts) · [motorRegresivo.ts](src/nucleo/motorRegresivo.ts) | Cómo se razona: hacia adelante y hacia atrás, con factores de certeza. |
| **4. Interfaz** | [formulario.ts](src/ui/formulario.ts) · [panelConsulta.ts](src/ui/panelConsulta.ts) · [lectura.ts](src/ui/lectura.ts) · [seguimiento.ts](src/ui/seguimiento.ts) · [grafo.ts](src/ui/grafo.ts) | Cómo entra y sale la información. Entrada 100 % por opciones cerradas. |

Ninguna pieza conoce los detalles de las otras. El motor no sabe que existe una
interfaz; la interfaz no sabe cómo se razona. Por eso el conocimiento puede
crecer sin recompilar nada más que el JSON.

## Cómo razona

Encadenamiento hacia adelante, guiado por datos:

1. Parte de los hechos observados.
2. En cada ciclo evalúa **todas** las reglas contra la base de hechos.
3. Las reglas cuyas premisas se cumplen aportan certeza a su conclusión.
4. Esa conclusión puede ser un **hecho intermedio**, que habilita otras reglas.
5. Repite hasta el punto fijo: un ciclo completo sin cambios.

El paso 4 es lo que lo hace un motor de inferencia y no una tabla de búsqueda.
Ejemplo real de la base:

```
R01:  SI arranque = no_enciende
      Y  ventiladores = no_giran          →  sintoma = sin_alimentacion   CF 0.95
      Y  led_placa = apagado

R03:  SI sintoma = sin_alimentacion       →  falla = fuente_poder         CF 0.80
```

`sin_alimentacion` no lo observó nadie: lo dedujo R01, y R03 lo consumió.

### Factores de certeza

Propagación por regla, con el mínimo de las premisas — una cadena no puede ser
más fuerte que su eslabón más débil:

```
CF(conclusión) = CF(regla) × min(CF de las premisas)
```

Cuando varias reglas concluyen lo mismo, sus aportes se combinan con la fórmula
de MYCIN, que es conmutativa y nunca se escapa de `[-1, 1]`. Las reglas de CF
negativo (R46–R48) son **evidencia en contra**: si el equipo arranca normal, la
fuente no está muerta, y la hipótesis cae sola.

Los aportes se guardan **por regla**, no acumulados en un número. Eso hace que
recalcular sea idempotente y que el árbol de explicación se pueda reconstruir
entero, hasta las observaciones originales.

## Las tres rutas de razonamiento

La misma base de conocimiento se puede recorrer de tres formas. **Cambiar de
ruta no cambia las conclusiones: cambia el camino y lo que cuesta llegar.**

### Progresiva — guiada por datos

El cuestionario completo, una sola pasada. Es la ruta descrita arriba.

### Regresiva — guiada por objetivos

[motorRegresivo.ts](src/nucleo/motorRegresivo.ts). Arranca sin ningún dato y
pregunta de a una. Para cada falla del catálogo arma un árbol Y/O hacia abajo:

```
META: falla = fuente_poder
  └─ R03 exige: sintoma = sin_alimentacion   ← derivable ⇒ se baja un nivel
       └─ R01 exige: arranque                ← preguntable ⇒ SE PREGUNTA
                     ventiladores            ← preguntable ⇒ SE PREGUNTA
                     led_placa               ← preguntable ⇒ SE PREGUNTA
```

La **frontera** de una hipótesis es el conjunto de atributos preguntables que
todavía podrían mover su certeza. Frontera vacía = hipótesis agotada.

Qué preguntar se decide por **discriminación ponderada por costo**: gana la
pregunta que más hipótesis vivas puede mover, con más peso a las que ya tienen
apoyo parcial, dividido por lo que le cuesta al técnico conseguir el dato
(`costo` en la base: 1 observación directa, 3 hay que abrir el gabinete).

Preguntar mal no da un resultado incorrecto: da doce preguntas donde alcanzaban
cuatro.

### Híbrida — tamizaje y después búsqueda dirigida

Primero las preguntas marcadas `triage` (baratas, sin abrir nada) para acotar el
espacio, y recién ahí regresiva sobre lo que sobrevivió.

### Precondiciones: no preguntar lo que no viene al caso

Cada pregunta declara en la base cuándo tiene sentido hacerla:

```json
"id": "sintomas_so",
"aplica_si": [{ "atributo": "arranque", "operador": "en",
                "valor": ["enciende_y_apaga", "reinicia_bucle", "arranca_normal"] }]
```

Sin esto el motor regresivo elegía por discriminación pura y **le preguntaba
por el sistema operativo a un equipo que no prende**: `sintomas_so` aparece en
nueve reglas, así que puntuaba altísimo, y ninguna de esas reglas menciona el
arranque.

Ojo con la semántica, que **no es la de una condición de regla**:

| | Atributo desconocido |
|---|---|
| En una **regla** | la premisa queda en suspenso |
| En una **precondición** | la pregunta no aplica *todavía* |

Esa diferencia ordena el interrogatorio sin fijar ningún orden a mano.
`arranque` no depende de nada, así que es la única que aplica al principio;
recién al responderla se habilitan las que dependían de ella. **El orden emerge
del conocimiento, no de una lista.**

La carga valida que las precondiciones solo dependan de otras preguntas y que
no formen ciclos — dos preguntas que se esperan mutuamente no se harían nunca y
la consulta quedaría trabada en silencio.

En la ruta progresiva esto se ve como revelado progresivo: las preguntas que no
vienen al caso se ocultan, y **si una respuesta deja de aplicar se borra**. Ese
borrado no es cosmético: sin él, marcar "arranca normal", responder lo de la red
y después corregir a "no enciende" dejaría un hecho afirmando algo sobre un
equipo muerto, y el motor razonaría sobre una contradicción sin enterarse.

### Mundo abierto, con una salvedad

Un atributo que **nunca se preguntó** es *desconocido*, no falso: sus reglas
quedan en suspenso y el atributo entra en la frontera. Pero una vez preguntado,
lo no elegido se toma como falso — y eso incluye el **"no lo sé"**: si el dato
no se puede conseguir, esas reglas no van a disparar nunca en esta consulta.
Cerrar el mundo recién *después* de preguntar es lo que permite terminar.

### Cuándo parar

La progresiva termina sola en el punto fijo. La regresiva **no tiene final
natural** y hay que decirle explícitamente cuándo callarse: certeza del líder
sobre el umbral con margen suficiente sobre el segundo, frontera vacía en todas
las hipótesis vivas, o preguntas agotadas.

### Medición

Mismos casos, mismas reglas, mismos factores de certeza:

| Caso | Progresiva | Regresiva | Híbrida |
|---|---|---|---|
| RAM mal asentada tras golpe | 11 preguntas → 92 % | **4** → 92 % | 5 → 92 % |
| Disco mecánico muriendo | 11 preguntas → 89 % | **8** → 89 % | 8 → 89 % |
| Fuente muerta tras corte | 11 preguntas → 95 % | **5** → 95 % | 5 → 95 % |

Mismos diagnósticos y mismos factores de certeza por las tres rutas.

Dos cosas que las heurísticas produjeron solas, sin estar programadas:
`arranque` sale siempre primero porque es la que más discrimina, y `led_placa`
—la única que obliga a abrir el gabinete— queda para el final.

Y un resultado honesto: sobre esta base la híbrida **no ahorra preguntas** frente
a la regresiva pura. Su ventaja es otra: garantiza que las primeras siempre sean
baratas. En bases más grandes, donde recorrer todas las hipótesis en cada paso
se vuelve caro, el tamizaje sí paga.

## La cadena, dibujada

La pestaña **Cadena** del panel de lectura dibuja el razonamiento en vez de
contarlo. La base de conocimiento *es* un hipergrafo dirigido —nodos = hechos,
reglas = hiperaristas— y ahí se materializa a partir de la traza:

```
observados  →  reglas  →  síntomas deducidos  →  reglas  →  fallas
```

Las reglas se dibujan como nodos intermedios porque son el punto de unión de una
conjunción: el nodo Y del árbol. Así se ve qué premisas confluyen en cada
disparo, que es justo lo que un diagrama de flechas simples no muestra.

El layout es Sugiyama simplificado: capas por profundidad desde los hechos
observados, orden por baricentro para reducir cruces, columnas centradas.
Clic en cualquier nodo resalta su derivación completa — hacia atrás lo que lo
sostiene, hacia adelante lo que produjo. Las aristas de evidencia en contra van
punteadas en rojo, y el grosor es proporcional al aporte de certeza.

## Por qué la entrada es solo de opciones

El motor hace *pattern matching* sobre valores simbólicos exactos. Un texto
libre habría que interpretarlo, y ahí ya deja de ser un sistema experto clásico
para ser otra cosa. Con opciones cerradas el vocabulario queda garantizado: es
imposible producir un hecho que ninguna regla pueda reconocer.

## Extender el conocimiento

Todo vive en [knowledge_base.json](knowledge_base.json). Agregar una regla no
requiere tocar TypeScript. La carga valida integridad referencial y **falla
ruidosamente** si una regla apunta a un valor inexistente, concluye un
diagnóstico fuera del catálogo o deja una falla inalcanzable — porque una regla
que nunca dispara es el peor modo de fallo de un sistema basado en reglas: el
sistema sigue respondiendo, solo que incompleto, y nadie se entera.
