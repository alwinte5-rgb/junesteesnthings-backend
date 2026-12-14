'use strict';
const {gameHandlers}=require('../../games/takeover/takeover');
function registerGames(app,dependencies){
  const {requireAdmin}=dependencies;
  const {guard,owner,page,api}=gameHandlers(app,dependencies);
  app.get('/admin/games',requireAdmin,guard,owner,page);
  app.get('/admin/games/state',requireAdmin,guard,owner,api(true,'state'));
  app.post('/admin/games/create',requireAdmin,guard,owner,api(true,'create'));
  app.post('/admin/games/action',requireAdmin,guard,owner,api(true,'action'));
}
module.exports={registerGames};
