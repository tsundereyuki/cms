import * as migration_20261211_094410_initial from './20261211_094410_initial';

export const migrations = [
  {
    up: migration_20261211_094410_initial.up,
    down: migration_20261211_094410_initial.down,
    name: '20261211_094410_initial'
  },
];
