# Overview and Key Metrics

The heart is a muscular, four-chambered pump that drives blood through two circuits at once. Each side works in step with the other, so the lungs and the body are served by every beat. The numbers below summarize what it does in a resting adult.

```entry
{"kind":"stats","variant":"cards","figures":[{"value":"4","label":"Chambers"},{"value":"4","label":"Valves"},{"value":"60-100","label":"Resting bpm"},{"value":"5 L/min","label":"Cardiac output"}]}
```

The right side receives deoxygenated blood and sends it to the lungs; the left side receives oxygenated blood and sends it to the body. This split is called the dual circulation, and it is what lets the heart keep high pressure in the body while protecting the lungs.

# The Four Chambers

The atria are thin-walled receiving chambers. The ventricles are thick-walled pumping chambers, and the left ventricle is the thickest of all because it pushes blood around the entire body. A wall called the septum separates the two sides.

```drawing {#fig-anatomy}
{"shapes": [{"kind": "rect", "at": [5, 5], "size": [42, 30]}, {"kind": "rect", "at": [53, 5], "size": [42, 30]}, {"kind": "rect", "at": [5, 38], "size": [42, 32]}, {"kind": "rect", "at": [53, 38], "size": [42, 32]}, {"kind": "text", "at": [26, 20], "text": "Right atrium", "align": "center"}, {"kind": "text", "at": [74, 20], "text": "Left atrium", "align": "center"}, {"kind": "text", "at": [26, 54], "text": "Right ventricle", "align": "center"}, {"kind": "text", "at": [74, 54], "text": "Left ventricle", "align": "center"}], "caption": "Schematic anatomy of the four chambers"}
```

```chart {#fig-pressure}
{"chartType":"bar","title":"Peak systolic pressure by chamber","labels":["Right atrium","Right ventricle","Left atrium","Left ventricle"],"datasets":[{"label":"mmHg","data":[6,25,10,120]}],"caption":"Peak systolic pressure by chamber"}
```

Pressure rises sharply from the atria to the ventricles, and the left ventricle generates about five times the pressure of the right.

# Heart Valves and Wall Layers

::: {.columns}
::: {.column width="50%"}
**Atrioventricular valves** sit between the atria and ventricles. The tricuspid is on the right and the mitral on the left. They close at the start of systole.
:::
::: {.column width="50%"}
**Semilunar valves** sit at the exits of the ventricles. The pulmonary valve guards the pulmonary trunk and the aortic valve guards the aorta. They close when arterial pressure exceeds ventricular pressure.
:::
:::

| Valve | Type | Location | Prevents Backflow Into |
|---|---|---|---|
| Tricuspid | Atrioventricular | Right atrium to right ventricle | Right atrium |
| Pulmonary | Semilunar | Right ventricle to pulmonary trunk | Right ventricle |
| Mitral | Atrioventricular | Left atrium to left ventricle | Left atrium |
| Aortic | Semilunar | Left ventricle to ascending aorta | Left ventricle |

::: {.callout variant="info" title="Three Layers of the Heart Wall"}
From outer to inner surface, the cardiac wall consists of the **epicardium** (visceral serous pericardium containing coronary vessels), the **myocardium** (spiraling bundles of cardiac muscle responsible for contraction), and the **endocardium** (smooth endothelial lining continuous with the great vessels).
:::

# Dual Circulation Pathway

Deoxygenated blood returns from systemic tissues via the superior and inferior venae cavae, passes through the right heart to the lungs for oxygenation, and returns to the left heart for systemic distribution. The figure traces the complete sequence of chambers, valves, and major vessels.

```mermaid {#fig-flow caption="Pulmonary and systemic blood flow through the four heart chambers"}
flowchart TD
  A[Systemic Tissues] --> B
  subgraph R[Right Heart - Deoxygenated]
    B[Venae Cavae] --> C[Right Atrium]
    C -->|Tricuspid Valve| D[Right Ventricle]
    D -->|Pulmonary Valve| E[Pulmonary Trunk]
  end
  E --> F[Lungs - Gas Exchange]
  F --> G
  subgraph L[Left Heart - Oxygenated]
    G[Pulmonary Veins] --> H[Left Atrium]
    H -->|Mitral Valve| I[Left Ventricle]
    I -->|Aortic Valve| J[Aorta]
  end
  J --> A
```

# Electrical Conduction and Cardiac Cycle

Contraction is coordinated by specialized autorhythmic nodal tissue and conducting fibers rather than external nerves. Impulse generation begins in the sinoatrial (SA) node and spreads sequentially so that the atria finish contracting before ventricular systole begins.

```mermaid {#fig-conduction caption="Intrinsic electrical conduction pathway of the heart"}
flowchart TD
  SA[SA Node - Pacemaker] --> AV[AV Node - Brief Delay]
  AV --> HIS[Bundle of His]
  HIS --> RB[Right Bundle Branch]
  HIS --> LB[Left Bundle Branch]
  RB --> PF[Purkinje Fibers]
  LB --> PF
  PF --> VC[Ventricular Contraction]
```

Each heartbeat cycles through coordinated electrical and mechanical phases, driving the rapid pressure shifts in the left heart shown below.

```entry
{"kind":"timeline","variant":"compact","milestones":[{"date":"Phase 1","event":"Atrial systole tops off ventricular filling (P wave)."},{"date":"Phase 2","event":"Isovolumetric contraction closes AV valves (S1 sound)."},{"date":"Phase 3","event":"Rapid ejection opens the semilunar valves and pushes blood into the aorta and pulmonary trunk."},{"date":"Phase 4","event":"Isovolumetric relaxation closes the semilunar valves (S2 sound)."},{"date":"Phase 5","event":"Rapid filling as the AV valves open again."}]}
```

```chart {#fig-cycle}
{"chartType":"line","title":"Left heart pressures across the cardiac cycle","labels":["Atrial Systole","Isovol. Contraction","Rapid Ejection","Reduced Ejection","Isovol. Relaxation","Rapid Filling"],"datasets":[{"label":"Left Ventricle","data":[10,80,120,100,20,5]},{"label":"Aorta","data":[80,80,120,100,95,85]},{"label":"Left Atrium","data":[12,8,6,8,10,5]}],"yAxisLabel":"Pressure (mmHg)","caption":"Approximate left ventricular, aortic, and left atrial pressures across the cardiac cycle"}
```

The cycle repeats roughly once a second at rest, and its timing shortens mainly in diastole when the heart rate rises.
