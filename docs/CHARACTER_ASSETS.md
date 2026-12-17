# Assets de Personalização de Personagem — MYTHFORGE FRONTIER

Este documento descreve a organização de pastas, a construção anatômica e técnica de `cabelo_base.mfs` e `rosto_base.mfs`, o sistema de encaixe/escala na cabeça de `player_modelo.mfs` e o guia passo a passo para estudar e criar novos cabelos e rostos no **MYTHFORGE VOXEL STUDIO**.

---

## 1. Estrutura de Pastas Oficial

Todos os modelos 3D do projeto ficam sob `public/assets/models/`. Os assets modulares do jogador seguem a estrutura:

```text
public/assets/models/characters/player/
├── character-assets.json          # Manifesto que registra corpos, cabelos e rostos disponíveis
├── base/
│   └── body/
│       └── player_modelo.mfs      # Corpo-base articulado oficial do jogador
├── face/
│   ├── .gitkeep
│   └── rosto_base.mfs             # Modelo-base funcional e editável de rosto (.mfs)
├── hair/
│   ├── .gitkeep
│   └── cabelo_base.mfs            # Modelo-base funcional e editável de cabelo (.mfs)
└── equipment/
    └── .gitkeep                   # Pasta reservada para futuras roupas, armaduras e acessórios
```

> **Nota sobre caminhos:** nos arquivos reais do repositório Vite (`public/`), a raiz dos modelos fica em `public/assets/models/characters/player/` (ou seja, `hair/cabelo_base.mfs` e `face/rosto_base.mfs`). Em runtime, o servidor serve `public/` na raiz `/`, resultando nas URLs `/assets/models/characters/player/hair/cabelo_base.mfs` e `/assets/models/characters/player/face/rosto_base.mfs`.

---

## 2. Como `cabelo_base.mfs` foi Construído

`cabelo_base.mfs` é um modelo voxel 3D real, neutro e organizado em blocos editáveis no formato `MYTHFORGE_MFS` (`version: "1.4.0"`), projetado para se encaixar diretamente sobre a cabeça **6×6×6** de `player_modelo.mfs`.

### Dimensões e organização em blocos/grupos
- **Bounding box total:** `8 × 6 × 8` voxels (`x: -4..3`, `y: 0..5`, `z: -4..3`), totalizando 19 blocos editáveis (153 voxels expandidos).
- **Cavidade interna aberta:** a região `x: -3..2`, `y: 0..3`, `z: -3..2` é propositalmente oca embaixo. Isso cria uma **abertura inferior** compatível com o encaixe direto sobre o crânio (`hum_head`, `6×6×6`), sem sobreposição de faces (zero Z-fighting).
- **Grupos editáveis no Studio (`metadata.groups`):**
  1. `grp_hair_crown` (**Coroa Superior**, `y = 4..5`): massa superior arredondada que repousa diretamente acima do topo do crânio (`hum_head` maxY), com quinas chanfradas para evitar formato de bloco rígido.
  2. `grp_hair_fringe` (**Franja Frontal**, `y = 3..4`, `z = 3`): franja curta acima da testa e mechas laterais nas têmporas (`x = -3` e `x = 2`), mantendo os olhos e sobrancelhas completamente desobstruídos.
  3. `grp_hair_sides` (**Laterais e Costeletas**, `x = -4` e `x = 3`, `y = 1..3`): painéis laterais escalonados que descem suavemente ao redor das orelhas/têmporas sem invadir o rosto.
  4. `grp_hair_back` (**Nuca Posterior**, `z = -4`, `y = 0..3`): cobertura posterior e acabamento estreitado na nuca (`y = 0`).
- **Origem, pivô e orientação:**
  - Frente do modelo voltada para `+Z`, topo em `+Y`.
  - `transform.pivot = { "x": 0, "y": 4, "z": 0 }`: marca exatamente a base da coroa interna que encosta no topo da cabeça (`hairSocket`). Assim, você pode alongar a nuca para baixo (`y < 0`) ou aumentar o topo (`y > 5`) no Studio sem deslocar a altura em que o cabelo assenta na cabeça.
- **Materiais e cores editáveis:** utiliza `mat_matte_clay` (`Fosco Padrão`, opacidade `1.0`) e inclui os 7 materiais padrão do MYTHFORGE VOXEL STUDIO em `metadata.materials`, com variação sutil de tons castanhos (`#5a3d2a` topo -> `#2d1d13` nuca) prontos para pintura ou troca de material.

---

## 3. Como `rosto_base.mfs` foi Construído

`rosto_base.mfs` é um modelo voxel 3D facial limpo e simétrico (`symmetryX: true`), projetado para encaixar exatamente sobre a face frontal (`+Z`) da cabeça `6×6×6` de `player_modelo.mfs`.

### Dimensões e organização em blocos/grupos
- **Bounding box total:** `6 × 6 × 2` voxels (`x: -3..2`, `y: 0..5`, `z: 0..1`), composto por 19 blocos editáveis (34 voxels expandidos).
- **Grupos editáveis no Studio (`metadata.groups`):**
  1. `grp_face_base` (**Base Facial**): testa (`y = 5`, `x: -2..1` com cantos livres para encaixe das têmporas do cabelo), maçãs do rosto, ponte nasal e queixo (`y = 0`) no tom de pele `#d6b394` compatível com `player_modelo.mfs`.
  2. `grp_face_brows` (**Sobrancelhas**, `y = 4`, `x = -2` e `x = 1`): sobrancelhas neutras separadas pela glabela.
  3. `grp_face_eyes` (**Olhos**, `y = 3`, `x = -2` e `x = 1`): posicionados no terço superior médio com 1 voxel de margem lateral e 2 voxels de espaçamento central.
  4. `grp_face_nose` (**Nariz**, `y = 2`, `x: -1..0`, `z: 0..1`): base nasal com relevo de `1` voxel em `+Z` (`z = 1`) para leitura tridimensional em vista de perfil.
  5. `grp_face_mouth` (**Boca**, `y = 1`, `x: -1..0`): expressão neutra equilibrada.
- **Origem, pivô e orientação:**
  - Frente voltada para `+Z`, fundo encostado em `z = 0`.
  - `transform.pivot = { "x": 0, "y": 0, "z": 0 }`, acoplado via `pivotMode: "bottom-back"` no `faceSocket`.

---

## 4. Escala, Sockets e Encaixe Automático no Jogo

### Medidas de referência de `player_modelo.mfs`
- **Cabeça (`hum_head`):** `6 × 6 × 6` voxels (no corpo: `x: -3..2`, `y: 22..27`, `z: -3..2`).
- **Corpo completo:** `28` voxels de altura escalados para `1.89 m` em jogo (**`0.0675 m` por voxel**).
- **Unidade nativa do Studio:** `spatialUnit.baseUnitCm = 0.8` (`0.008 m` por voxel).
- **Conversão automática (`studio_to_character`):** `0.0675 / 0.008 = 8.4375x`, garantindo que 1 voxel do cabelo ou rosto tenha **exatamente** o mesmo tamanho físico de 1 voxel da cabeça.

### Sockets na cabeça (`rig.headGroup`)
Os encaixes são definidos em `src/game/rendering/characterAppearanceBuilder.ts` e configurados sem código adicional em `public/assets/models/characters/player/character-assets.json`:

| Ativo | Socket | `pivotMode` | `offset` | Resultado na cabeça (`6×6×6`) |
| --- | --- | --- | --- | --- |
| `cabelo_base.mfs` | `hairSocket` (`centerX, maxY, centerZ`) | `mfs-pivot` (`{x:0, y:4, z:0}`) | `{0, 0, 0}` | A camada `y=4` assenta no topo da cabeça (`y=0.405m`), `y=5` forma a coroa e `y=0..3` envolve laterais e nuca. |
| `rosto_base.mfs` | `faceSocket` (`centerX, minY, maxZ`) | `bottom-back` (`{0, 0, 0}`) | `{0, 0, 0}` | O plano `z=0` encosta rente na face `+Z` (`z=+0.2025m`), cobrindo `y=0..5` com o nariz saltando para `z=1`. |

### Como o jogo carrega, anima e esconde peças automaticamente
- Ambos os sockets são filhos de `rig.headGroup`, acompanhando todas as animações (`idle`, `walk`, `run`, `jump`, combate) e a escala proporcional (`heightScale` e `proportionScale`).
- Ao equipar qualquer capacete/elmo, `hairSocket.visible` é ocultado automaticamente; em primeira pessoa (`first_person_workbench`), `headGroup` inteiro é ocultado.

---

## 5. Como Estudar e Criar Novos Cabelos e Rostos a partir dos Modelos-Base

### Fluxo recomendado no MYTHFORGE VOXEL STUDIO
1. **Abra como ponto de partida:** carregue `cabelo_base.mfs` ou `rosto_base.mfs` no MYTHFORGE VOXEL STUDIO.
2. **Estude os grupos e limites:**
   - Para **cabelos**, mantenha a região central `x: -3..2, y: 0..3, z: -3..2` livre (cavidade da cabeça) para evitar penetração na face/crânio, e preserve `transform.pivot.y = 4` se usar `pivotMode: "mfs-pivot"`. Você pode adicionar coques, tranças, rabos de cavalo na nuca (`z <= -4`), franjas mais longas (`z = 3, y <= 4`) ou topetes (`y >= 6`).
   - Para **rostos**, mantenha a grade `6×6` (`x: -3..2, y: 0..5`) com frente voltada para `+Z` e costas do rosto em `z = 0`. Você pode alterar cor dos olhos, adicionar barba/bigode no grupo da boca/queixo (`y = 0..1, z = 1`), cicatrizes ou novas expressões de sobrancelha.
3. **Edite materiais e cores livremente:** ajuste a cor hexadecimal de qualquer bloco ou troque `materialId` entre os materiais do arquivo (`mat_matte_clay`, `mat_forged_steel`, `mat_burnished_gold`, etc.).
4. **Exporte / Salve:** salve no formato oficial `MYTHFORGE_MFS` (`.mfs`), preservando `spatialUnit.baseUnitCm: 0.8`.

---

## 6. Como Cadastrar um Novo Modelo no MYTHFORGE FRONTIER

1. Copie o novo `.mfs` para a pasta correta:
   - Cabelo: `public/assets/models/characters/player/hair/meu_cabelo.mfs`
   - Rosto: `public/assets/models/characters/player/face/meu_rosto.mfs`
2. Adicione a entrada correspondente em `public/assets/models/characters/player/character-assets.json`:

```json
{
  "id": "meu_cabelo",
  "name": "Meu Novo Cabelo",
  "description": "Descrição exibida no Criador de Personagens.",
  "path": "/assets/models/characters/player/hair/meu_cabelo.mfs",
  "format": "MYTHFORGE_MFS",
  "attachment": {
    "socket": "hairSocket",
    "pivotMode": "mfs-pivot",
    "scaleMode": "studio_to_character",
    "scale": 1,
    "offset": { "x": 0, "y": 0, "z": 0 },
    "rotationDeg": { "x": 0, "y": 0, "z": 0 }
  }
}
```

> Se o novo cabelo **não** tiver cavidade para baixo (apenas volume acima do topo da cabeça, com `minY = 0`), você também pode usar `"pivotMode": "bottom-center"` em vez de `"mfs-pivot"`.

3. Recarregue o jogo: o novo item aparecerá automaticamente na aba **Cabelo** ou **Rosto** do Criador de Personagem e funcionará no mundo 3D sem alterar código TypeScript.
