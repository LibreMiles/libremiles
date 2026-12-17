// Original 24-unit grid. Pair each symbol with a visible label or an accessible name.
const fs=require('node:fs')
const path=require('node:path')
const sharp=require('sharp')
const root=path.join(__dirname,'dist')
const glyphs={
  wallet:['M3 10h18v7q0 4-4 4H7q-4 0-4-4Z','M5 7V6q0-1 2-1.5L15 2M10 7l9-2v2m-9 11 5-5m-6 1 4 1 1 3'],
  accounts:['M3 7l9-4 9 4-9 4Z','M3 12l9 4 9-4M3 17l9 4 9-4'],
  feed:['M3 4h14v14q0 2 2 2H6q-3 0-3-3Z','M17 8h4v10a2 2 0 0 1-2 2M7 9h6M7 13h6M7 16h3'],
  expiries:['M5 5h14a2 2 0 0 1 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2Z','M3 10h18M8 3v4m8-4v4M8 14h.2m3.8 0h.2m3.8 0h.2M8 17.5h.2m3.8 0h.2'],
  sync:['','M3.5 10a8.8 8.8 0 0 1 15.8-3.1L21 9m0-5v5h-5M20.5 14a8.8 8.8 0 0 1-15.8 3.1L3 15m0 5v-5h5'],
  settings:['M10 3h4l.6 2.3 2.3 1.3 2.3-.7 2 3.4-1.8 1.8v2l1.8 1.7-2 3.4-2.3-.7-2.3 1.3L14 21h-4l-.6-2.2-2.3-1.3-2.3.7-2-3.4 1.8-1.7v-2L2.8 9.3l2-3.4 2.3.7 2.3-1.3Z','M15.3 12a3.3 3.3 0 1 0-6.6 0 3.3 3.3 0 1 0 6.6 0'],
  flight:['M4 15.5 7 16l4-5-8-4 2-1 9 1.5 4.5-4.2q2.7-2 2.8.3 0 1.1-1.2 2.3L16.5 10 18 19l-1.6 1.6-3.7-7.3-5 4 .4 3.7-1.1.4-1.9-3.2-3.1-1.6Z',''],
  hotel:['M5 21V5q0-2 2-2h10q2 0 2 2v16Z','M3 21h18M10 21v-5h4v5M9 7h1m4 0h1M9 11h1m4 0h1'],
  card:['M5 5h14q2.5 0 2.5 2.5v9q0 2.5-2.5 2.5H5q-2.5 0-2.5-2.5v-9Q2.5 5 5 5Z','M3 10h18M7 15h3'],
  rewards:['M12 3q1 7 9 9-8 1.5-9 9-1.5-7.5-9-9 7.5-2 9-9Z','M19 3v4m-2-2h4'],
  saved:['M5 5q0-2 2-2h10q2 0 2 2v16l-7-4.5L5 21Z',''],
  notifications:['M4 17q2-3 2-7a6 6 0 0 1 12 0q0 4 2 7Z','M10 20q2 2.5 4 0M12 3V2']
}
async function build(){
  for(const [name,[shape,detail]] of Object.entries(glyphs)){
    for(const [theme,color] of Object.entries({light:'#133247',dark:'#e6f3fa','light-active':'#006b57','dark-active':'#71f3cd'})){
      const dir=path.join(root,'ui',theme)
      fs.mkdirSync(dir,{recursive:true})
      const src='<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" stroke="'+color+'" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none">'+(shape?'<path d="'+shape+'" fill="'+color+'" fill-opacity="'+(theme.endsWith('active')?'.18':'0')+'"/>':'')+(detail?'<path d="'+detail+'"/>':'')+'</svg>'
      fs.writeFileSync(path.join(dir,name+'.svg'),src)
      await sharp(Buffer.from(src),{density:216}).resize(72).png().toFile(path.join(dir,name+'@3x.png'))
    }
  }
}
build().catch(e=>{console.error(e);process.exitCode=1})
