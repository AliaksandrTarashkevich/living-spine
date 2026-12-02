'use strict';
(function () {
  const world = {
    discSpeed: 3000, slow: false, paused: false, sel: 2, mode: 'glucose', turbo: 0,
  };
  world.heart = new SP.Heart();
  world.csf = new SP.CSF(world.heart);
  world.bones = SP.bodies.filter((b) => !b.ghost).map((b) => new SP.Bone(b, 20));
  world.discs = SP.discs.map((d) => new SP.Disc(d));
  world.aorta = new SP.Aorta(world.heart);
  window.world = world;

  const R = new SP.Renderer(document.getElementById('spine'), world);
  const ui = new SP.UI(world, R);
  window.renderer = R; window.ui = ui;

  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!world.paused) {
      const dtr = dt * (world.slow ? 0.25 : 1);
      const H = world.heart;
      H.step(dtr);
      const f = H.at(H.boneF, H.theta);
      world.csf.step(dtr);
      for (const b of world.bones) b.step(dtr, f);
      world.aorta.step(dtr);
      if (world.turbo) {
        for (const d of world.discs) if (d.time < world.turbo) d.advance(600, 150);
        if (world.discs.every((d) => d.time >= world.turbo)) world.turbo = 0;
      } else {
        for (const d of world.discs) d.advance(dtr * world.discSpeed);
      }
      ui.tick(dtr);
    }
    R.draw();
    ui.draw();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
