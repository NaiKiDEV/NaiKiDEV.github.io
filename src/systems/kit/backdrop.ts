import { FramebufferTexture, Mesh, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, Vector2, type WebGLRenderer } from "three";

const vertex = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const fragment = `
  uniform sampler2D uPicture;
  varying vec2 vUv;
  void main() {
    gl_FragColor = vec4(texture2D(uPicture, vUv).rgb, 1.0);
  }
`;

export interface Backdrop {
  keep(): void;
  draw(): void;
  dispose(): void;
}

export function createBackdrop(renderer: WebGLRenderer): Backdrop {
  const material = new ShaderMaterial({ vertexShader: vertex, fragmentShader: fragment, uniforms: { uPicture: { value: null } }, depthTest: false, depthWrite: false });
  const plane = new PlaneGeometry(2, 2);
  const scene = new Scene();
  scene.add(new Mesh(plane, material));
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const size = new Vector2();
  let picture: FramebufferTexture | null = null;

  return {
    keep() {
      renderer.getDrawingBufferSize(size);
      if (!picture || picture.image.width !== size.x || picture.image.height !== size.y) {
        picture?.dispose();
        picture = new FramebufferTexture(size.x, size.y);
        material.uniforms.uPicture.value = picture;
      }
      renderer.setRenderTarget(null);
      renderer.copyFramebufferToTexture(picture);
    },
    draw() {
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
    },
    dispose() {
      picture?.dispose();
      material.dispose();
      plane.dispose();
    },
  };
}
