import fs from 'node:fs'
import vm from 'node:vm'
const files={}, window={}
vm.runInNewContext(fs.readFileSync('public/catalog.js','utf8'),{window})
for(const path of fs.readdirSync('public',{recursive:true})){
 const file='public/'+path
 if(fs.statSync(file).isFile())files['/'+path]=fs.readFileSync(file,'base64')
}
fs.writeFileSync('dist/server/index.js',fs.readFileSync('worker/index.js','utf8')+'\nconst catalog='+JSON.stringify(window.LB_PRODUCTS)+',files='+JSON.stringify(files))
