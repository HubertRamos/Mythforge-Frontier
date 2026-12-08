interface SharedAtlasInstance {
  albedoAtlas: THREE.DataTexture;
  dataAtlas: THREE.DataTexture;
  refs: number;
}

let sharedAtlasInstance: SharedAtlasInstance | null = null;

function acquireSharedTerrainAtlasPair(maxAnisotropy = 1): {
  albedoAtlas: THREE.DataTexture;
  dataAtlas: THREE.DataTexture;
  release: () => void;
} {
  if (!sharedAtlasInstance) {
    const pair = createTerrainAtlasTexturePair(maxAnisotropy);
    sharedAtlasInstance = {
      albedoAtlas: pair.albedoAtlas,
      dataAtlas: pair.dataAtlas,
      refs: 0,
    };
  } else {
    const targetAniso = Math.max(1, maxAnisotropy);
    if (sharedAtlasInstance.albedoAtlas.anisotropy < targetAniso) {
      sharedAtlasInstance.albedoAtlas.anisotropy = targetAniso;
      sharedAtlasInstance.albedoAtlas.needsUpdate = true;
      sharedAtlasInstance.dataAtlas.anisotropy = targetAniso;
      sharedAtlasInstance.dataAtlas.needsUpdate = true;
    }
  }
  sharedAtlasInstance.refs++;
  const instance = sharedAtlasInstance;
  let released = false;
  return {
    albedoAtlas: instance.albedoAtlas,
    dataAtlas: instance.dataAtlas,
    release: () => {
      if (released) return;
      released = true;
      instance.refs--;
      if (instance.refs <= 0) {
        instance.albedoAtlas.dispose();
        instance.dataAtlas.dispose();
        if (sharedAtlasInstance === instance) {
          sharedAtlasInstance = null;
        }
      }
    },
  };
}