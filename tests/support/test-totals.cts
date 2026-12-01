'use strict';
module.exports=function totals(output: any): any{
 const result: Record<string, any>={};for(const key of ['tests','pass','fail','cancelled','skipped','todo']){const values=[...output.matchAll(new RegExp('^# '+key+' (\\d+)\\r?$','gm'))];if(values.length!==1)throw Error('Missing or ambiguous TAP total: '+key);result[key]=Number(values[0][1]);}
 if((result as any).tests<1||(result as any).pass!==(result as any).tests||(result as any).fail||(result as any).cancelled||(result as any).skipped||(result as any).todo)throw Error('Qualification requires every test to pass: '+JSON.stringify(result));
 return result;
};
