'use strict';
// Simulate a future activated release in a disposable test process only.
(require('./history-gates.cjs') as typeof import('./history-gates.cjs')).install({rich:true,historical:true});
