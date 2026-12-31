// The rear-view mirror: a strip at the top of the picture showing what is behind the car (Settings > Display). A camera behind
// the rear wing draws the scene once more, small and on every second frame, and the strip is laid over the finished picture
// the wrong way round, as a mirror shows it.
(function (G) {
  'use strict';
  const F1 = G.F1, THREE = G.THREE;
  if (!THREE) return;

  // the strip on the screen: its height as a share of the picture's, how many times wider it is, its distance from the top
  const TALL = 0.115, SHAPE = 4.5, TOP = 0.014, WIDEST = 0.62;
  // the camera: metres behind the car's middle and above the road, how far down it looks at LOOK metres, its angle across
  const BACK = 2.75, UP = 1.12, LOOK = 40, LOOK_UP = 0.55, ACROSS = 62;
  const EVERY = 2; // (frames to one new picture)
  const SPECK = 1.5; // (what covers less than this many pixels either side of its middle is left out)
  const DRIVING = new Set(['chase', 'far', 'tcam', 'cockpit', 'helmet', 'nose', 'side']);

  const VERTEX = `
    uniform vec4 uAt;
    varying vec2 vAt;
    void main() {
      vAt = position.xy * 0.5 + 0.5;
      gl_Position = vec4(mix(uAt.xy, uAt.zw, vAt), 0.0, 1.0);
    }`;
  // Rounded, with a thin dark frame. FINISHED: the picture has been through the camera's curve already (post effects off)
  const FRAGMENT = `
    uniform sampler2D uPicture;
    uniform vec2 uSize;
    varying vec2 vAt;
    void main() {
      float corner = uSize.y * 0.12, frame = max(1.5, uSize.y * 0.018);
      vec2 out2 = abs(vAt - 0.5) * uSize - uSize * 0.5 + corner;
      float edge = length(max(out2, 0.0)) + min(max(out2.x, out2.y), 0.0) - corner;
      gl_FragColor = vec4(texture2D(uPicture, vec2(1.0 - vAt.x, vAt.y)).rgb, 1.0);
      #ifndef FINISHED
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      #endif
      gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.02), smoothstep(-frame - 0.75, -frame + 0.75, edge));
      gl_FragColor.a = 1.0 - smoothstep(-0.75, 0.75, edge);
      if (gl_FragColor.a <= 0.0) discard;
    }`;

  // the strip's place in a picture of this size: [left, top, right, bottom]
  function strip(width, height) {
    const wide = Math.min(height * TALL * SHAPE, width * WIDEST), left = (width - wide) / 2, top = height * TOP;
    return [left, top, left + wide, top + wide / SHAPE];
  }

  // Draws with whatever is too small to be seen on this glass left out: a third of the scenery's draws
  function withoutSpecks(camera, tall, draw) {
    const test = THREE.Frustum.prototype, inView = test.intersectsSphere, eye = camera.position;
    const least = SPECK * 2 * Math.tan(camera.fov * Math.PI / 360) / tall;
    test.intersectsSphere = function (ball) {
      const size = ball.radius / least;
      return ball.center.distanceToSquared(eye) < size * size && inView.call(this, ball);
    };
    try {
      draw();
    } finally {
      test.intersectsSphere = inView;
    }
  }

  class RearView {
    constructor(renderer, scene) {
      this.renderer = renderer;
      this.scene = scene;
      this.camera = new THREE.PerspectiveCamera(15, SHAPE, 0.2, 1000);
      this.camera.fov = 2 * Math.atan(Math.tan(ACROSS * Math.PI / 360) / SHAPE) * 180 / Math.PI;
      this.flat = new THREE.Camera();
      this.sheet = new THREE.Scene();
      this.quad = null;
      this.picture = null; // (what the camera draws into, or the texture its picture is copied to)
      this.canvas = new THREE.Vector2();
      this.frame = 0;
      this.drawn = false;
    }

    // hdr: the scene is drawn in its own light and the picture is finished later (post effects on)
    fit(hdr) {
      const { width, height } = this.renderer.getDrawingBufferSize(this.canvas);
      const [left, top, right, bottom] = strip(width, height);
      const wide = Math.round(right - left), tall = Math.round(bottom - top);
      if (this.picture && this.hdr === hdr && this.wide === wide && this.width === width && this.height === height) return;
      this.free();
      Object.assign(this, { hdr, wide, tall, width, height, frame: 0 });
      const depth = hdr && new THREE.DepthTexture(wide, tall, THREE.FloatType);
      this.picture = hdr
        ? new THREE.WebGLRenderTarget(wide, tall, { type: THREE.HalfFloatType, samples: 4, depthTexture: depth })
        : new THREE.FramebufferTexture(wide, tall);
      const material = new THREE.ShaderMaterial({
        vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthTest: false, depthWrite: false,
        defines: hdr ? {} : { FINISHED: 1 },
        uniforms: {
          uPicture: { value: hdr ? this.picture.texture : this.picture },
          uSize: { value: new THREE.Vector2(wide, tall) },
          uAt: { value: new THREE.Vector4(-wide / width, 1 - 2 * (top + tall) / height, wide / width, 1 - 2 * top / height) }
        }
      });
      this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
      this.quad.frustumCulled = false;
      this.sheet.add(this.quad);
    }

    place(car, ground, far) {
      const cos = Math.cos(car.h), sin = Math.sin(car.h), { camera } = this;
      camera.position.set(car.x - cos * BACK, ground + UP, car.y - sin * BACK);
      camera.lookAt(car.x - cos * LOOK, ground + LOOK_UP, car.y - sin * LOOK);
      if (camera.far !== far) {
        camera.far = far;
        camera.updateProjectionMatrix();
      }
      camera.updateMatrixWorld();
    }

    // The view behind the car, before the frame's own picture is drawn. (The sun's shadows are the ones laid for that picture)
    look(car, ground, far, hdr) {
      this.fit(hdr);
      this.drawn = true;
      if (this.frame++ % EVERY) return;
      this.place(car, ground, far);
      const { renderer } = this, shadows = renderer.shadowMap.autoUpdate;
      renderer.shadowMap.autoUpdate = false;
      if (hdr) {
        renderer.setRenderTarget(this.picture);
        this.shoot();
        renderer.setRenderTarget(null);
      } else {
        this.throughScreen();
      }
      renderer.shadowMap.autoUpdate = shadows;
    }

    shoot() {
      withoutSpecks(this.camera, this.tall, () => this.renderer.render(this.scene, this.camera));
    }

    // Without post effects every material is built for the screen itself, and a target of its own would have them all built
    // anew: so it is drawn in a corner of the screen, copied from there, and the frame's own picture goes over it
    throughScreen() {
      const { renderer, wide, tall } = this, ratio = renderer.getPixelRatio();
      renderer.setRenderTarget(null);
      renderer.setViewport(0, 0, wide / ratio, tall / ratio);
      renderer.setScissor(0, 0, wide / ratio, tall / ratio);
      renderer.setScissorTest(true);
      this.shoot();
      renderer.copyFramebufferToTexture(new THREE.Vector2(0, 0), this.picture);
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, this.width / ratio, this.height / ratio);
    }

    // over the finished picture; exposure and grade as the picture has them
    lay(exposure) {
      if (!this.drawn) return;
      this.drawn = false;
      const { renderer } = this, { autoClear, toneMapping, toneMappingExposure } = renderer;
      renderer.setRenderTarget(null);
      renderer.autoClear = false;
      renderer.toneMapping = THREE.CustomToneMapping;
      renderer.toneMappingExposure = exposure;
      renderer.render(this.sheet, this.flat);
      Object.assign(renderer, { autoClear, toneMapping, toneMappingExposure });
    }

    free() {
      if (!this.picture) return;
      if (this.picture.depthTexture) this.picture.depthTexture.dispose();
      this.picture.dispose();
      this.quad.geometry.dispose();
      this.quad.material.dispose();
      this.sheet.remove(this.quad);
      this.picture = this.quad = null;
    }
  }

  F1.R3RearView = { create: (renderer, scene) => new RearView(renderer, scene), strip, shows: mode => DRIVING.has(mode) };
})(typeof window !== 'undefined' ? window : globalThis);
