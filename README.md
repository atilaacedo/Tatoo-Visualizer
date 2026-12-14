# InkSpace 3D — Planejador Espacial de Tatuagens

MVP 100% client-side para visualizar, projetar e ajustar tatuagens em 3D sobre um modelo humanoide usando WebGL, Three.js (`@react-three/fiber`, `@react-three/drei`, `three-stdlib` `DecalGeometry`) e HTML5 Canvas.

## Funcionalidades

- **Viewport 3D de estúdio**: iluminação suave offline (`Environment` + `Lightformer` + `ContactShadows`), `OrbitControls` e presets de câmera.
- **Modelo humanoide 3D**: suporte a upload de modelos externos `.glb`/`.gltf` com fallback procedural orgânico contínuo (malha SDF + Surface Nets) e seletor com 5 tons de pele.
- **Upload & Modo Stencil**: upload de `.png`, `.jpg` e `.webp` com remoção client-side de fundo claro (`alpha = 0`) controlada por limiar (threshold), além de 6 artes flash padrão para teste rápido.
- **Projeção por curvatura (`DecalGeometry`)**: raycasting no corpo 3D com `polygonOffset` anti z-fighting e `THREE.MultiplyBlending` com `premultipliedAlpha` para integrar o traço ao tom de pele.
- **Manipulação e camadas**: reposicionamento por clique, modo deslizar na pele, ajuste fino tangencial, escala, rotação (0°–360°), opacidade e gestão de camadas (selecionar, reordenar, ocultar e excluir).

## Rodar localmente

```bash
npm install
npm run dev
```

## Build de produção

```bash
npm run build
npm run preview
```
