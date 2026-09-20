import * as Phaser from 'phaser';
import {
  createRun,
  movePlayer,
  seededRandom,
  snapshot,
  stepRun,
  WORLD,
  POWERUPS,
  type Direction,
  type RunSnapshot,
} from './core';
import { GameAudio } from './audio';

export interface GameController {
  start: () => void;
  pause: () => void;
  resume: () => void;
  move: (direction: Direction) => void;
  sound: (enabled: boolean) => void;
  horn: () => void;
  destroy: () => void;
}

export function mountGame(
  parent: HTMLElement,
  onUpdate: (state: RunSnapshot) => void,
  onReady: () => void,
): GameController {
  const audio = new GameAudio();
  let state = createRun();
  let random = seededRandom(Date.now());
  let sceneReady = false;
  let disposed = false;
  let hudElapsed = 0;
  const publish = () => onUpdate(snapshot(state));
  const pause = () => {
    if (state.mode === 'running') {
      state.mode = 'paused';
      publish();
    }
  };
  const resume = () => {
    if (state.mode === 'paused') {
      state.mode = 'running';
      audio.unlock();
      publish();
    }
  };
  const start = () => {
    if (!sceneReady) return;
    state = createRun();
    state.mode = 'running';
    random = seededRandom(Date.now());
    (game.scene.getScene('DhakaDash') as DashScene).resetObjects();
    audio.unlock();
    audio.play('start');
    hudElapsed = 0;
    publish();
  };
  const toggle = () => {
    if (state.mode === 'running') pause();
    else if (state.mode === 'paused') resume();
    else start();
  };

  class DashScene extends Phaser.Scene {
    road!: Phaser.GameObjects.Graphics;
    reverseLights!: Phaser.GameObjects.Graphics;
    aura!: Phaser.GameObjects.Graphics;
    wheels!: Phaser.GameObjects.Graphics;
    impact!: Phaser.GameObjects.Graphics;
    sparks: {
      sprite: Phaser.GameObjects.Arc;
      age: number;
      vx: number;
      vy: number;
    }[] = [];
    streetSigns: Phaser.GameObjects.Text[] = [];
    shops: Phaser.GameObjects.Image[] = [];
    pedestrian?: Phaser.GameObjects.Image;
    crossingNotice!: Phaser.GameObjects.Text;
    reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
      .matches;
    player!: Phaser.GameObjects.Image;
    objects = new Map<number, Phaser.GameObjects.Image>();
    pickupText!: Phaser.GameObjects.Text;
    constructor() {
      super('DhakaDash');
    }

    preload() {
      this.load.image('dhaka-traffic', './dhaka-traffic-v1.2.png');
      this.load.image('cng-dhaka', './cng-compact-v1.1.png');
      this.load.spritesheet('dhaka-market', './dhaka-market-v1.1.png', {
        frameWidth: 627,
        frameHeight: 627,
      });
      this.load.spritesheet('dhaka-walkers', './dhaka-walkers-v1.1.png', {
        frameWidth: 627,
        frameHeight: 627,
      });
    }

    create() {
      if (disposed) return;
      sceneReady = true;
      this.makeTextures();
      if (this.textures.exists('dhaka-traffic')) {
        const traffic = this.textures.get('dhaka-traffic');
        traffic.add('bus-green', 0, 160, 0, 370, 740);
        traffic.add('bus-red', 0, 730, 0, 370, 740);
        traffic.add('car-white', 0, 180, 775, 320, 460);
        traffic.add('car-silver', 0, 750, 775, 320, 460);
      }
      this.road = this.add.graphics();
      this.reverseLights = this.add.graphics().setDepth(2);
      this.aura = this.add.graphics().setDepth(2);
      this.impact = this.add.graphics().setDepth(5);
      const labels = ['চায়ের দোকান', 'তাজা ফল', 'সবজি বাজার', 'মুদির দোকান'];
      if (this.textures.exists('dhaka-market')) {
        for (let index = 0; index < 8; index++) {
          const frame = (Math.floor(index / 2) + (index % 2)) % 4;
          const x = index % 2 ? 396 : 24;
          this.shops.push(
            this.add
              .image(x, 0, 'dhaka-market', frame)
              .setDisplaySize(48, 66)
              .setDepth(1),
          );
          this.streetSigns.push(
            this.add
              .text(x, 0, labels[frame], {
                fontFamily: 'Arial',
                fontSize: '7px',
                color: '#fff1c2',
                backgroundColor: frame % 2 ? '#98422e' : '#194d3c',
                padding: { x: 2, y: 3 },
                align: 'center',
              })
              .setOrigin(0.5)
              .setDepth(2),
          );
        }
      }
      if (this.textures.exists('dhaka-walkers'))
        this.pedestrian = this.add
          .image(54, 100, 'dhaka-walkers', 0)
          .setDisplaySize(34, 40)
          .setDepth(3)
          .setVisible(false);
      this.crossingNotice = this.add
        .text(210, 115, '', {
          fontFamily: 'Arial',
          fontSize: '12px',
          fontStyle: 'bold',
          color: '#ffe28a',
          backgroundColor: '#14392e',
          padding: { x: 9, y: 6 },
        })
        .setOrigin(0.5)
        .setDepth(5)
        .setVisible(false);
      this.player = this.add
        .image(
          WORLD.lanes[1],
          WORLD.playerY,
          this.textures.exists('cng-dhaka') ? 'cng-dhaka' : 'cng',
        )
        .setDisplaySize(80, 89)
        .setDepth(3);
      this.wheels = this.add.graphics().setDepth(4);
      this.pickupText = this.add
        .text(210, WORLD.playerY - 65, '+50 CHA!', {
          fontFamily: 'Courier New',
          fontSize: '18px',
          color: '#ffe28a',
          fontStyle: 'bold',
          stroke: '#14392e',
          strokeThickness: 4,
        })
        .setOrigin(0.5)
        .setDepth(5)
        .setAlpha(0);
      this.drawRoad();
      publish();
      onReady();
    }

    makeTextures() {
      const painter = this.make.graphics({ x: 0, y: 0 });
      const rect = (
        color: number,
        left: number,
        top: number,
        width: number,
        height: number,
        radius = 0,
      ) => {
        painter.fillStyle(color);
        if (radius) painter.fillRoundedRect(left, top, width, height, radius);
        else painter.fillRect(left, top, width, height);
      };
      const save = (name: string, width: number, height: number) => {
        painter.generateTexture(name, width, height);
        painter.clear();
      };
      rect(0x0a231e, 7, 14, 46, 68, 12);
      rect(0x102d28, 3, 52, 8, 21, 3);
      rect(0x102d28, 49, 52, 8, 21, 3);
      rect(0x2a9b67, 9, 11, 42, 65, 10);
      rect(0xf1d778, 13, 9, 34, 10, 5);
      rect(0x193b39, 15, 22, 30, 17, 4);
      rect(0x98c2b4, 18, 24, 24, 3);
      rect(0x68b379, 14, 43, 32, 20, 4);
      rect(0x328859, 18, 47, 24, 12, 2);
      rect(0xf2e7b3, 15, 69, 9, 4, 1);
      rect(0xf2e7b3, 36, 69, 9, 4, 1);
      rect(0xe2b756, 27, 44, 6, 18);
      rect(0xe2b756, 22, 49, 16, 6);
      save('cng', 60, 86);
      for (const [name, color] of [
        ['bus', 0xc77347],
        ['car', 0xc2ba8c],
      ] as const) {
        const tall = name === 'bus' ? 116 : 84;
        rect(0x112e28, 6, 9, 54, tall, 9);
        rect(0x132b28, 2, 23, 7, 22, 2);
        rect(0x132b28, 53, 23, 7, 22, 2);
        rect(color, 7, 3, 46, tall - 6, 7);
        rect(0xeee0ac, 8, 5, 44, 6, 3);
        rect(0x284d47, 12, 16, 36, 17, 3);
        rect(0x79a195, 15, 18, 30, 3);
        rect(name === 'bus' ? 0xebc674 : 0xe3d9ae, 14, 39, 32, tall - 68, 4);
        if (name === 'bus') {
          for (let stripe = 0; stripe < 4; stripe++)
            rect(0xa75237, 17, 47 + stripe * 9, 26, 3);
        }
        rect(0x1a3d37, 13, tall - 25, 34, 12, 3);
        rect(0xee7c51, 11, tall - 9, 8, 4);
        rect(0xee7c51, 41, tall - 9, 8, 4);
        save(name, 62, tall + 12);
      }
      painter.fillStyle(0x23322c);
      painter.fillEllipse(32, 20, 59, 29);
      painter.fillStyle(0x132923);
      painter.fillEllipse(30, 17, 46, 20);
      painter.lineStyle(2, 0x667966);
      painter.strokeEllipse(32, 18, 55, 26);
      save('pothole', 64, 40);
      rect(0x202f29, 5, 19, 7, 21);
      rect(0x202f29, 51, 19, 7, 21);
      rect(0xefcf67, 3, 4, 58, 21, 3);
      painter.fillStyle(0xa75338);
      for (let stripe = 0; stripe < 3; stripe++)
        painter.fillTriangle(
          8 + stripe * 19,
          4,
          21 + stripe * 19,
          4,
          8 + stripe * 19,
          25,
        );
      save('barrier', 64, 40);
      painter.fillStyle(0xf6d678, 0.13);
      painter.fillCircle(24, 24, 23);
      painter.fillStyle(0xf6d678);
      painter.fillEllipse(24, 32, 31, 7);
      painter.lineStyle(3, 0xf8e8b4);
      painter.strokeCircle(35, 21, 6);
      rect(0xf6e8bc, 12, 13, 22, 18, 5);
      painter.fillStyle(0xa66535);
      painter.fillEllipse(23, 14, 20, 5);
      painter.lineStyle(2, 0xf6e8bc, 0.8);
      painter.lineBetween(20, 4, 18, 9);
      painter.lineBetween(27, 3, 25, 8);
      save('cha', 48, 48);
      for (const [kind, color, symbol] of [
        ['jhalmuri', 0xffb64e, 'J'],
        ['shield', 0x83e0ce, 'R'],
      ] as const) {
        painter.fillStyle(color, 0.2);
        painter.fillCircle(24, 24, 24);
        painter.fillStyle(0x14392e);
        painter.fillCircle(24, 24, 19);
        painter.lineStyle(3, color);
        painter.strokeCircle(24, 24, 19);
        const label = this.make
          .text({
            x: 24,
            y: 24,
            text: symbol,
            style: {
              fontFamily: 'Arial',
              fontSize: '25px',
              fontStyle: 'bold',
              color: kind === 'jhalmuri' ? '#ffb64e' : '#83e0ce',
            },
          })
          .setOrigin(0.5);
        const texture = this.add.renderTexture(0, 0, 48, 48);
        texture.draw(painter);
        texture.draw(label);
        texture.saveTexture(kind);
        texture.destroy();
        label.destroy();
        painter.clear();
      }
      painter.destroy();
    }

    resetObjects() {
      this.reverseLights.clear();
      for (const spark of this.sparks) spark.sprite.destroy();
      this.sparks = [];
      this.impact.clear();
      for (const object of this.objects.values()) object.destroy();
      this.objects.clear();
      this.tweens.killAll();
      this.pickupText.setAlpha(0);
      this.player.clearTint().setAngle(0).setAlpha(1);
      this.wheels.clear();
      this.cameras.main.resetFX();
    }

    drawWheels() {
      const wheels = this.wheels;
      wheels.clear();
      if (!this.textures.exists('cng-dhaka')) return;
      wheels
        .setPosition(this.player.x, this.player.y)
        .setAngle(this.player.angle);
      const phase = (state.distance * 1.2) % 4;
      for (const left of [-27.4, 22.1]) {
        wheels.fillStyle(0x252724);
        wheels.fillRoundedRect(left, 32.1, 5.3, 8.1, 1);
        wheels.lineStyle(0.8, 0x697068, 0.8);
        for (let tread = 0; tread < 2; tread++) {
          const y = 32.5 + ((tread * 4 + phase) % 7);
          wheels.lineBetween(left + 0.5, y, left + 2.65, y + 0.6);
          wheels.lineBetween(left + 2.65, y + 0.6, left + 4.8, y);
        }
      }
    }

    drawRoad() {
      const graphics = this.road;
      const offset = state.scroll;
      graphics.clear();
      graphics.fillStyle(0x6c8060);
      graphics.fillRect(0, 0, 420, 660);
      graphics.fillStyle(0xb1ac87);
      graphics.fillRect(43, 0, 25, 660);
      graphics.fillRect(352, 0, 25, 660);
      graphics.fillStyle(0x424b3d);
      graphics.fillRect(68, 0, 284, 660);
      graphics.fillStyle(0x485141);
      graphics.fillRect(76, 0, 268, 660);
      for (let marker = -1; marker < 12; marker++) {
        const top = marker * 74 + (offset % 74);
        graphics.fillStyle(0xc7c09c, 0.65);
        graphics.fillRect(163, top, 3, 30);
        graphics.fillRect(255, top, 3, 30);
        graphics.fillStyle(marker % 2 ? 0xe2d7aa : 0x284638);
        graphics.fillRect(63, top, 6, 37);
        graphics.fillRect(351, top, 6, 37);
      }
      graphics.fillStyle(0xf1dc91, 0.16);
      graphics.fillRect(79, 0, 2, 660);
      graphics.fillRect(339, 0, 2, 660);
    }

    update(_time: number, delta: number) {
      if (disposed) return;
      const events = stepRun(state, delta / 1000, random);
      if (state.mode === 'ready') state.scroll += Math.min(delta, 50) * 0.025;
      this.drawRoad();
      this.shops.forEach((shop, index) => {
        const y =
          ((Math.floor(index / 2) * 340 + (index % 2) * 170 + state.scroll) %
            1360) -
          90;
        shop.setY(y);
        this.streetSigns[index].setY(y + 37);
      });
      const crossing = state.crossing;
      this.pedestrian?.setVisible(!!crossing);
      this.crossingNotice.setVisible(!!crossing && state.mode === 'running');
      if (crossing) {
        this.pedestrian
          ?.setPosition(crossing.x, crossing.y)
          .setAngle(crossing.direction === 1 ? 90 : -90)
          .setFrame(
            (crossing.direction === 1 ? 0 : 2) +
              (this.reducedMotion || crossing.wait > 0
                ? 0
                : Math.floor(state.elapsed * 5) % 2),
          );
        this.crossingNotice.setText(
          crossing.direction === 1
            ? '→ PEDESTRIAN CROSSING — GIVE WAY'
            : '← PEDESTRIAN CROSSING — GIVE WAY',
        );
      }
      this.aura.clear();
      this.impact.clear();
      if (state.mode === 'crashed' && state.crashPoint) {
        this.impact.lineStyle(3, 0xffb38b);
        this.impact.strokeCircle(state.crashPoint.x, state.crashPoint.y, 38);
        this.impact.lineBetween(
          state.playerX,
          WORLD.playerY,
          state.crashPoint.x,
          state.crashPoint.y,
        );
      }
      if (state.mode === 'running') {
        for (const spark of this.sparks) {
          const dt = Math.min(delta / 1000, 0.05);
          spark.age += dt;
          spark.sprite.x += spark.vx * dt;
          spark.sprite.y += spark.vy * dt;
          spark.sprite.setAlpha(Math.max(0, 1 - spark.age / 0.4));
          if (spark.age >= 0.4) spark.sprite.destroy();
        }
        this.sparks = this.sparks.filter((spark) => spark.age < 0.4);
      }
      this.tweens.timeScale = state.mode === 'paused' ? 0 : 1;
      if (state.boostLeft > 0 || state.shieldLeft > 0) {
        const color = state.boostLeft > 0 ? 0xffb64e : 0x83e0ce;
        this.aura.lineStyle(3, color, 0.9);
        this.aura.strokeEllipse(state.playerX, WORLD.playerY, 80, 114);
        this.aura.fillStyle(color, 0.12);
        this.aura.fillEllipse(state.playerX, WORLD.playerY, 80, 114);
        if (state.boostLeft > 0) {
          this.aura.lineStyle(3, color, 0.65);
          this.aura.lineBetween(
            state.playerX - 17,
            WORLD.playerY + 50,
            state.playerX - 17,
            WORLD.playerY + 82,
          );
          this.aura.lineBetween(
            state.playerX + 17,
            WORLD.playerY + 50,
            state.playerX + 17,
            WORLD.playerY + 82,
          );
        }
      }
      for (const [left, duration, radius, color] of [
        [state.boostLeft, POWERUPS.boostSeconds, 49, 0xffb64e],
        [state.shieldLeft, POWERUPS.shieldSeconds, 55, 0x83e0ce],
      ]) {
        if (left <= 0) continue;
        this.aura.lineStyle(3, color, 0.95);
        this.aura.beginPath();
        this.aura.arc(
          state.playerX,
          WORLD.playerY,
          radius,
          -Math.PI / 2,
          -Math.PI / 2 + (Math.PI * 2 * left) / duration,
          false,
        );
        this.aura.strokePath();
      }
      this.player.setPosition(state.playerX, WORLD.playerY);
      this.player.setAngle(
        state.mode === 'crashed'
          ? -13
          : this.reducedMotion
            ? 0
            : Phaser.Math.Clamp(
                (WORLD.lanes[state.lane] - state.playerX) / 10,
                -7,
                7,
              ),
      );
      const active = new Set(state.objects.map((object) => object.id));
      this.drawWheels();
      for (const [id, sprite] of this.objects)
        if (!active.has(id)) {
          sprite.destroy();
          this.objects.delete(id);
        }
      this.reverseLights.clear();
      for (const object of state.objects) {
        let sprite = this.objects.get(object.id);
        if (!sprite) {
          sprite = this.add
            .image(WORLD.lanes[object.lane], object.y, object.kind)
            .setDepth(object.kind === 'cha' ? 2 : 1);
          this.objects.set(object.id, sprite);
          if (
            (object.kind === 'bus' || object.kind === 'car') &&
            this.textures.exists('dhaka-traffic')
          ) {
            const variant = object.id % 2;
            sprite.setTexture(
              'dhaka-traffic',
              object.kind === 'bus'
                ? variant
                  ? 'bus-green'
                  : 'bus-red'
                : variant
                  ? 'car-white'
                  : 'car-silver',
            );
            sprite.setDisplaySize(
              object.kind === 'bus' ? 62 : 52,
              object.kind === 'bus' ? 124 : 76,
            );
          }
        }
        sprite.setY(object.y);
        if (
          (object.kind === 'car' || object.kind === 'bus') &&
          (object.reverseSpeed ?? 0) > 0
        ) {
          const x = WORLD.lanes[object.lane];
          const spread = object.kind === 'bus' ? 17 : 12;
          const rearY = object.y + (object.kind === 'bus' ? 46 : 26);
          this.reverseLights.fillStyle(0xfff3c9, 0.9);
          this.reverseLights.fillRect(x - spread - 2, rearY, 4, 2);
          this.reverseLights.fillRect(x + spread - 2, rearY, 4, 2);
        }
      }
      for (const event of events) {
        audio.play(event.type === 'powerup' ? event.kind : event.type);
        if (
          (event.type === 'pickup' || event.type === 'powerup') &&
          !this.reducedMotion
        ) {
          for (let i = 0; i < 8; i++) {
            const angle = (i * Math.PI) / 4;
            this.sparks.push({
              sprite: this.add
                .circle(
                  state.playerX,
                  WORLD.playerY - 20,
                  2.5,
                  event.type === 'powerup' && event.kind === 'shield'
                    ? 0x83e0ce
                    : 0xffd36b,
                )
                .setDepth(4),
              age: 0,
              vx: Math.cos(angle) * 75,
              vy: Math.sin(angle) * 75,
            });
          }
        }
        if (event.type !== 'crash') {
          this.tweens.killTweensOf(this.pickupText);
          this.pickupText
            .setText(
              event.type === 'near-miss'
                ? 'CLOSE ONE, MAMA!'
                : event.type === 'pickup'
                  ? '+50 CHA!'
                  : event.type === 'deflect'
                    ? 'BACHLAM!'
                    : event.kind === 'jhalmuri'
                      ? 'JHALMURI RUSH!'
                      : 'RICKSHAW SHIELD!',
            )
            .setPosition(state.playerX, WORLD.playerY - 57)
            .setAlpha(1);
          this.tweens.add({
            targets: this.pickupText,
            y: WORLD.playerY - (this.reducedMotion ? 57 : 110),
            alpha: 0,
            duration: 650,
          });
        } else {
          this.player.setTint(0xf69d73);
          if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches)
            this.cameras.main.shake(200, 0.008);
        }
      }
      hudElapsed += delta;
      if (events.length || (state.mode === 'running' && hudElapsed >= 100)) {
        hudElapsed = 0;
        publish();
      }
    }
  }

  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent,
    width: WORLD.width,
    height: WORLD.height,
    backgroundColor: '#294b3c',
    antialias: true,
    banner: false,
    audio: { noAudio: true },
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
    scene: DashScene,
    fps: { target: 60 },
    input: { keyboard: false },
  });
  const keydown = (event: KeyboardEvent) => {
    const element = event.target as HTMLElement;
    if (element.matches('input, textarea, select, [contenteditable="true"]'))
      return;
    const keys = [
      'ArrowLeft',
      'ArrowRight',
      'KeyA',
      'KeyD',
      'Space',
      'Escape',
      'KeyP',
      'KeyR',
      'KeyH',
    ];
    if (!keys.includes(event.code)) return;
    if (element.closest('button, a') && event.code === 'Space') return;
    event.preventDefault();
    if (event.repeat) return;
    if (event.code === 'ArrowLeft' || event.code === 'KeyA')
      movePlayer(state, -1);
    if (event.code === 'ArrowRight' || event.code === 'KeyD')
      movePlayer(state, 1);
    if (event.code === 'Space' || event.code === 'KeyP') toggle();
    if (event.code === 'Escape') pause();
    if (event.code === 'KeyR' && state.mode === 'crashed') start();
    if (event.code === 'KeyH') {
      audio.unlock();
      audio.play('horn');
    }
  };
  const visibility = () => {
    if (document.hidden) pause();
  };
  window.addEventListener('keydown', keydown);
  window.addEventListener('blur', pause);
  document.addEventListener('visibilitychange', visibility);
  return {
    start,
    pause,
    resume,
    move: (direction) => movePlayer(state, direction),
    sound: (enabled) => {
      audio.enabled = enabled;
      audio.unlock();
    },
    horn: () => {
      audio.unlock();
      audio.play('horn');
    },
    destroy: () => {
      disposed = true;
      window.removeEventListener('keydown', keydown);
      window.removeEventListener('blur', pause);
      document.removeEventListener('visibilitychange', visibility);
      audio.destroy();
      game.destroy(true);
    },
  };
}
