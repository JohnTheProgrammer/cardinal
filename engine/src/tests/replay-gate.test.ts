// Engine-workspace instantiation of the replay gate over the builtin games.
// @cardinal/mtg runs the same suite over the cube harness (mtg/src/tests/).
import { replayGateSuite } from '../conformance/replay-gate-suite.js';
import { engineHarnesses } from '../conformance/games.js';

replayGateSuite(engineHarnesses());
