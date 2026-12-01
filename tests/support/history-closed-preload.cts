'use strict';
(require('./history-gates.cjs') as typeof import('./history-gates.cjs')).install({rich:false,historical:false});
// history-gates explicitly carries this selection into actual domain workers.
