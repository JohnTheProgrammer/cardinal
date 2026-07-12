// MTG instantiation of the engine's replay-gate suite (determinism at the
// seat boundary — see @cardinal/engine/conformance/replay-gate-suite.js).
import { replayGateSuite } from '@cardinal/engine/conformance/replay-gate-suite.js';
import { mtgHarness } from '../conformance.js';

replayGateSuite([mtgHarness()]);
