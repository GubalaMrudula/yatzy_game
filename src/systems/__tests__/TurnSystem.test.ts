/**
 * TurnSystem unit tests — covers roll/hold/score cycle and round advancement.
 */

import { describe, it, expect } from 'vitest';
import { DiceSystem } from '../DiceSystem';
import { ScoreSystem } from '../ScoreSystem';
import { TurnSystem } from '../TurnSystem';

// Deterministic RNG helpers
const fixed = (v: number) => () => v;

describe('TurnSystem (solo)', () => {
  it('starts at round 1 with awaitingRoll and rollsUsed=0', () => {
    const ts = new TurnSystem(new DiceSystem(fixed(0)), new ScoreSystem(), { mode: 'solo', difficulty: 'hard' });
    const snap = ts.start();
    expect(snap.round).toBe(1);
    expect(snap.currentPlayer).toBe('player');
    expect(snap.rollsUsed).toBe(0);
    expect(snap.phase).toBe('awaitingRoll');
    expect(snap.canRoll).toBe(true);
    expect(snap.canHold).toBe(false);
    expect(snap.canScore).toBe(false);
  });

  it('roll() increments rollsUsed and eventually enters scoring phase', () => {
    const ts = new TurnSystem(new DiceSystem(fixed(0.99)), new ScoreSystem(), { mode: 'solo', difficulty: 'hard' });
    ts.start();

    const a = ts.roll();
    expect(a.rollsUsed).toBe(1);
    expect(a.phase).toBe('rolling');

    const b = ts.roll();
    expect(b.rollsUsed).toBe(2);

    const c = ts.roll();
    expect(c.rollsUsed).toBe(3);
    expect(c.phase).toBe('scoring');
  });

  it('chooseCategory applies score then advances to next round with reset dice', () => {
    const diceSystem = new DiceSystem(fixed(0)); // face 1
    const scoreSystem = new ScoreSystem();
    const ts = new TurnSystem(diceSystem, scoreSystem, { mode: 'solo', difficulty: 'hard' });

    ts.start();
    ts.roll();
    ts.roll();
    ts.roll();

    const transition = ts.chooseCategory('ones');
    expect(transition.steps.length).toBeGreaterThanOrEqual(2);

    const afterScore = transition.steps[0];
    expect(afterScore.playerTotal).toBe(5);

    const nextTurn = transition.steps[transition.steps.length - 1];
    expect(nextTurn.round).toBe(2);
    expect(nextTurn.rollsUsed).toBe(0);
    expect(nextTurn.canRoll).toBe(true);
    expect(scoreSystem.getCard('player').ones).toBe(5);
  });

  it('throws when choosing a category before first roll', () => {
    const ts = new TurnSystem(new DiceSystem(fixed(0)), new ScoreSystem(), { mode: 'solo', difficulty: 'hard' });
    ts.start();
    expect(() => ts.chooseCategory('chance')).toThrow(/before first roll/i);
  });
});

describe('TurnSystem (vs-ai)', () => {
  it('after player scores, AI turn is applied and control returns to player on next round', () => {
    const diceSystem = new DiceSystem(fixed(0)); // face 1
    const scoreSystem = new ScoreSystem();
    const ts = new TurnSystem(diceSystem, scoreSystem, { mode: 'vs-ai', difficulty: 'hard' });

    ts.start();
    ts.roll();
    ts.roll();
    ts.roll();

    const transition = ts.chooseCategory('ones');
    const last = transition.steps[transition.steps.length - 1];

    // Player scored ones = 5.
    expect(scoreSystem.getCard('player').ones).toBe(5);

    // AI should have scored exactly one category during its placeholder turn.
    const aiFilledCount = Object.values(scoreSystem.getCard('ai')).filter((v) => v !== null).length;
    expect(aiFilledCount).toBe(1);

    // Back to player at round 2.
    expect(last.currentPlayer).toBe('player');
    expect(last.round).toBe(2);
    expect(last.rollsUsed).toBe(0);
  });
});
