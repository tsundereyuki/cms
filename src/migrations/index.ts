import * as migration_20261211_094410_initial from './20261211_094410_initial';
import * as migration_20261219_180514_branding from './20261219_180514_branding';
import * as migration_20261220_060605_git_remotes from './20261220_060605_git_remotes';
import * as migration_20261220_064011_git_auto_backup from './20261220_064011_git_auto_backup';

export const migrations = [
  {
    up: migration_20261211_094410_initial.up,
    down: migration_20261211_094410_initial.down,
    name: '20261211_094410_initial',
  },
  {
    up: migration_20261219_180514_branding.up,
    down: migration_20261219_180514_branding.down,
    name: '20261219_180514_branding',
  },
  {
    up: migration_20261220_060605_git_remotes.up,
    down: migration_20261220_060605_git_remotes.down,
    name: '20261220_060605_git_remotes',
  },
  {
    up: migration_20261220_064011_git_auto_backup.up,
    down: migration_20261220_064011_git_auto_backup.down,
    name: '20261220_064011_git_auto_backup'
  },
];
