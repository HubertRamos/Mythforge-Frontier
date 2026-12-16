# Assets de Personalização de Personagem — MYTHFORGE FRONTIER

Este documento descreve a organização de pastas, o formato `.mfs`, os pontos de encaixe e o fluxo completo para fornecer os modelos-base e adicionar novos modelos de personalização criados no **MYTHFORGE VOXEL STUDIO**.

---

## 1. Estrutura de Pastas

Todos os modelos 3D do projeto ficam sob `public/assets/models/`. Os assets modulares do jogador estão organizados em:

```text
public/assets/models/characters/player/
├── character-assets.json          # Manifesto que registra corpos, cabelos e rostos disponíveis
├── base/
│   └── body/
│       └── player_modelo.mfs      # Corpo-base articulado oficial do jogador (já presente)
├── face/
│   ├── .gitkeep
│   └── base_face.mfs              # [A FORNECER] Modelo-base de rosto em formato .mfs
├── hair/
│   ├── .gitkeep
│   └── base_hair.mfs              # [A FORNECER] Modelo-base de cabelo em formato .mfs
└── equipment/
    └── .gitkeep                   # Pasta reservada para futuras roupas, armaduras e acessórios
```

### Resumo direto — onde colocar cada arquivo:
1. **Novo cabelo `.mfs`**: `public/assets/models/characters/player/hair/` (arquivo inicial esperado: `base_hair.mfs`).
2. **Novo rosto `.mfs`**: `public/assets/models/characters/player/face/` (arquivo inicial esperado: `base_face.mfs`).
3. **Futuros modelos de corpo `.mfs`**: `public/assets/models/characters/player/base/body/`.
4. **Futuras roupas, armaduras e acessórios `.mfs`**: `public/assets/models/characters/player/equipment/` (estrutura reservada; sistema de personalização de equipamentos ainda não habilitado).

---

## 2. Como o Jogo Identifica e Carrega Cada Arquivo

O carregamento utiliza exclusivamente o pipeline unificado de `.mfs` do projeto (sem carregadores duplicados e sem geometrias procedurais provisórias de cabelo/rosto):

1. **Manifesto de Personagem (`public/assets/models/characters/player/character-assets.json`)**:
   - Lido por `src/game/character/characterAssetRegistry.ts` (`loadCharacterAssetManifest()`).
   - Define os itens visíveis no **Criador de Personagens** separados pelas categorias `bodies`, `hair`, `face` e `equipment`.
2. **Corpo-base (`player_modelo.mfs`)**:
   - Configurado em `src/game/character/playerVisualConfig.ts` (`ACTIVE_PLAYER_VISUAL_CONFIG`), registrado em `src/game/assets/assetRegistry.ts` (`player_player_modelo`) e listado em `character-assets.json`.
   - Carregado por `externalAssetLoader.loadParsedMfs(...)`, decodificado por `mfsParser.ts` (`parseMfsText`) e montado no esqueleto articulado por `src/game/rendering/mfsCharacterRigBuilder.ts`.
3. **Cabelo e Rosto (`.mfs`)**:
   - Quando o jogador seleciona uma peça no Criador ou entra no mundo/inventário, `src/game/rendering/characterAppearanceBuilder.ts` consulta o registro no manifesto e chama `externalAssetLoader.loadParsedMfs(cacheKey, entry.path)`.
   - O arquivo `.mfs` é decodificado por `mfsParser.ts` e compilado em malha 3D voxel com normais cúbicas por `src/game/assets/mfsGeometryCompiler.ts` (`compileMfsToObject3D`).
   - As peças são montadas diretamente nos sockets do rig em `src/game/rendering/characterModel.ts` (`hairSocket` e `faceSocket`), ambos filhos de `rig.headGroup`.
   - Se `base_hair.mfs` ou `base_face.mfs` ainda não existir na pasta, o carregador marca o status como `'missing'` sem erros nem travamentos, mantendo o socket vazio e exibindo o aviso de arquivo pendente no Criador.

---

## 3. Como Adicionar um Novo Modelo Sem Alterar Código

Para **cabelos** e **rostos** compatíveis com o sistema de encaixe modular:

1. Exporte seu modelo no **MYTHFORGE VOXEL STUDIO** no formato `MYTHFORGE_MFS` (`.mfs`).
2. Copie o arquivo `.mfs` para a pasta da categoria:
   - Cabelo: `public/assets/models/characters/player/hair/meu_cabelo.mfs`
   - Rosto: `public/assets/models/characters/player/face/meu_rosto.mfs`
3. Abra `public/assets/models/characters/player/character-assets.json` e adicione um novo objeto na lista `"hair"` ou `"face"`, usando o mesmo padrão do modelo-base:

```json
{
  "id": "meu_cabelo",
  "name": "Meu Cabelo",
  "description": "Descrição exibida no criador.",
  "path": "/assets/models/characters/player/hair/meu_cabelo.mfs",
  "format": "MYTHFORGE_MFS",
  "attachment": {
    "socket": "hairSocket",
    "pivotMode": "bottom-center",
    "scaleMode": "studio_to_character",
    "scale": 1,
    "offset": { "x": 0, "y": 0, "z": 0 },
    "rotationDeg": { "x": 0, "y": 0, "z": 0 }
  }
}
```

4. Recarregue o jogo: o novo item aparecerá automaticamente na aba correspondente do Criador de Personagem e poderá ser selecionado, salvo na seed e renderizado em 3D sem alterar código TypeScript.

---

## 4. Configurações de Encaixe e Referência de Escala

### Dimensões de referência da cabeça (`player_modelo.mfs`)
- A cabeça atual (`hum_head`) possui **6 voxels de largura × 6 voxels de altura × 6 voxels de profundidade**.
- O corpo completo possui **28 voxels de altura** escalados para `1.89 m` em jogo (`0.0675 m` por voxel do corpo).
- A unidade padrão de estúdio em `player_modelo.mfs` é `spatialUnit.baseUnitCm = 0.8` (`0.008 m`).

### Campos de `attachment` em `character-assets.json`
| Campo | Valores suportados | Função |
| --- | --- | --- |
| `socket` | `"hairSocket"` \| `"faceSocket"` \| `"headCenter"` | Ponto de encaixe em `headGroup`. `hairSocket` fica no topo central da cabeça (`centerX, maxY, centerZ`); `faceSocket` fica na frente inferior da cabeça (`centerX, minY, maxZ`). |
| `pivotMode` | `"bottom-center"` \| `"bottom-back"` \| `"top-center"` \| `"center"` \| `"mfs-pivot"` \| `"origin"` | Define qual ponto da caixa envolvente do `.mfs` é posicionado no `(0,0,0)` do socket. Cabelos usam `"bottom-center"` por padrão; rostos usam `"bottom-back"` para encostar sem z-fighting na face frontal (`+Z`). |
| `scaleMode` | `"studio_to_character"` \| `"explicit"` \| `"native"` | `"studio_to_character"` converte a escala do estúdio (`baseUnitCm` e `transform.scale`) proporcionalmente ao tamanho de voxel do corpo-base (`~8.4375x`). `"explicit"` usa `parsed.voxelSizeMeters * scale`. `"native"` mantém metros literais do `.mfs`. |
| `scale` | número (`1` padrão) | Multiplicador adicional aplicado sobre `scaleMode`. |
| `offset` | `{ "x", "y", "z" }` (em metros) | Deslocamento fino relativo ao socket (ex.: baixar uma franja com `y` negativo). |
| `rotationDeg` | `{ "x", "y", "z" }` (em graus) | Rotação corretiva em graus caso o modelo tenha sido exportado em outro eixo frontal (padrão do jogo: rosto voltado para `+Z`). |

### Como as animações e a escala corporal funcionam juntas
- Como `hairSocket` e `faceSocket` são filhos diretos de `rig.headGroup`, ambos acompanham todas as rotações de cabeça e tronco em `idle`, `walk`, `run`, `jump`, combate e modo de exploração.
- A escala corporal atua em `rig.bodyPivot` (`scale(proportionScale, heightScale, proportionScale)`), escalando corpo, cabeça, cabelo e rosto de maneira sincronizada mantendo os pés em `y = 0.000m`.
- Ao equipar capacete (`headArmorGroup.visible = true`), `rig.hairSocket` é ocultado automaticamente para evitar clipping.

---

## 5. Limitações Atuais Conhecidas

1. **Descoberta de arquivos no navegador**: aplicações estáticas Vite/Web não conseguem listar pastas do servidor em tempo de execução sem backend. Por isso, além de colocar o `.mfs` na pasta correta, é necessário cadastrá-lo em `public/assets/models/characters/player/character-assets.json`.
2. **Assets iniciais pendentes do usuário**: `base_hair.mfs` e `base_face.mfs` ainda não existem no repositório (apenas `player_modelo.mfs` existe para o corpo-base). Enquanto não forem exportados do MYTHFORGE VOXEL STUDIO e copiados para `hair/` e `face/`, essas peças ficam vazias sem erro.
3. **Cores e materiais**: as variações cromáticas automáticas via código foram removidas; cabelos e rostos usam diretamente as cores e materiais PBR definidos no próprio arquivo `.mfs`.
4. **Novos modelos de corpo**: adicionar um novo corpo em `base/body/` e em `character-assets.json` exige que ele utilize os mesmos `jointComponentId` (`hum_pelvis`, `hum_chest`, `hum_head`, etc.) definidos em `src/game/character/playerVisualConfig.ts`; esqueletos com nomes diferentes exigem atualização de código em `playerVisualConfig.ts` e `assetRegistry.ts`.
5. **Categoria `equipment/`**: a pasta está preparada para futuras roupas, armaduras e acessórios em `.mfs`, mas o carregamento e a seleção de equipamentos no Criador ainda não foram implementados.
