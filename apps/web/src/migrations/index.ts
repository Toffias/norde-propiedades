import * as migration_20260922_201015_initial from './20260922_201015_initial';
import * as migration_20260922_232616_blog from './20260922_232616_blog';
import * as migration_20261023_171229_about_team from './20261023_171229_about_team';
import * as migration_20261029_195908_about_stat_icon from './20261029_195908_about_stat_icon';
import * as migration_20261102_014740_site_appearance from './20261102_014740_site_appearance';
import * as migration_20261104_180209_google_reviews from './20261104_180209_google_reviews';
import * as migration_20261115_013758_users_admin_role from './20261115_013758_users_admin_role';
import * as migration_20261127_164724_team_member_show_whatsapp from './20261127_164724_team_member_show_whatsapp';
import * as migration_20261208_205820_neighborhood_covers from './20261208_205820_neighborhood_covers';

export const migrations = [
  {
    up: migration_20260922_201015_initial.up,
    down: migration_20260922_201015_initial.down,
    name: '20260922_201015_initial',
  },
  {
    up: migration_20260922_232616_blog.up,
    down: migration_20260922_232616_blog.down,
    name: '20260922_232616_blog',
  },
  {
    up: migration_20261023_171229_about_team.up,
    down: migration_20261023_171229_about_team.down,
    name: '20261023_171229_about_team',
  },
  {
    up: migration_20261029_195908_about_stat_icon.up,
    down: migration_20261029_195908_about_stat_icon.down,
    name: '20261029_195908_about_stat_icon',
  },
  {
    up: migration_20261102_014740_site_appearance.up,
    down: migration_20261102_014740_site_appearance.down,
    name: '20261102_014740_site_appearance',
  },
  {
    up: migration_20261104_180209_google_reviews.up,
    down: migration_20261104_180209_google_reviews.down,
    name: '20261104_180209_google_reviews',
  },
  {
    up: migration_20261115_013758_users_admin_role.up,
    down: migration_20261115_013758_users_admin_role.down,
    name: '20261115_013758_users_admin_role',
  },
  {
    up: migration_20261127_164724_team_member_show_whatsapp.up,
    down: migration_20261127_164724_team_member_show_whatsapp.down,
    name: '20261127_164724_team_member_show_whatsapp',
  },
  {
    up: migration_20261208_205820_neighborhood_covers.up,
    down: migration_20261208_205820_neighborhood_covers.down,
    name: '20261208_205820_neighborhood_covers'
  },
];
