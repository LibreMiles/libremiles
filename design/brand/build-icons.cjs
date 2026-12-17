// Run with Node and sharp available. Both masters are retained beside this file.
const fs = require('node:fs')
const path = require('node:path')
const sharp = require('sharp')
const root = path.join(__dirname, 'dist')
const master = path.join(__dirname,'libremiles-selected.png')
const wallet = path.join(__dirname,'libremiles-selected-cutout.png')
const navy='#021429', mint='#71f3cd'
const file = name => {
  const p=path.join(root,name)
  fs.mkdirSync(path.dirname(p),{recursive:true})
  return p
}
const write = (name,data) => fs.writeFileSync(file(name),data)
const json = (name,data) => write(name,JSON.stringify(data,null,2)+'\n')
// A single-color pocket with a jet-shaped cutout stays legible on small surfaces.
const pocket='M11 34V25Q11 17 19 15L67 2Q75 0 77 8L78 10L31 22Q21 24 21 34Z M27 34Q27 29 34 27L82 15Q90 13 90 21V34Z M4 38H96V78Q96 93 81 93H19Q4 93 4 78Z'
const plane='M17 75L23 71L33 72L45 62L23 52L31 48L57 53L70 45Q82 39 80 48Q79 52 66 62L63 81L56 86L53 69L39 77L36 86L31 88L28 79Z'
const mono = c => '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="1000" height="1000"><path fill-rule="evenodd" fill="'+c+'" d="'+pocket+plane+'"/></svg>'
const fav = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="512" height="512"><rect width="128" height="128" rx="28" fill="'+navy+'"/><g transform="translate(14 16)"><path fill="#38d8ba" d="'+pocket+'"/><path fill="#005853" d="M4 38H96V78Q96 93 81 93H19Q4 93 4 78Z"/><path fill="white" d="'+plane+'"/></g></svg>'
const vector = (data,n) => sharp(Buffer.from(data)).resize(n,n,{fit:'contain',background:'#0000'}).png().toBuffer()
const png = (src,n) => sharp(src).resize(n,n).png().toBuffer()
async function padded(src,n,factor,color='#0000') {
  const side=Math.round(n*factor),off=Math.floor((n-side)/2)
  return sharp({create:{width:n,height:n,channels:4,background:color}}).composite([{input:await png(src,side),top:off,left:off}]).png().toBuffer()
}
async function ico(name,sizes){
  const parts = await Promise.all(sizes.map(n=>n<=48?vector(fav,n):png(master,n)))
  const header=Buffer.alloc(6+16*parts.length)
  header.writeUInt16LE(1,2)
  header.writeUInt16LE(parts.length,4)
  let at=header.length
  parts.forEach((buf,i)=>{
    const k=6+i*16
    header[k]=header[k+1]=sizes[i]%256
    header.writeUInt16LE(1,k+4)
    header.writeUInt16LE(32,k+6)
    header.writeUInt32LE(buf.length,k+8)
    header.writeUInt32LE(at,k+12)
    at+=buf.length
  })
  write(name,Buffer.concat([header,...parts]))
}
async function build(){
  for(const asset of ['index.html','README.md']) write(asset,fs.readFileSync(path.join(__dirname,'kit',asset)))
  write('preview.png',fs.readFileSync(path.join(__dirname,'icons/preview.png')))
  write('brand/wallet-original.png',fs.readFileSync(master))
  write('brand/wallet-cutout.png',fs.readFileSync(wallet))
  for(const [n,src,name] of [[112,wallet,'header'],[256,master,'app']])
    await sharp(src).resize(n==112?147:n).extract(n==112?{left:17,top:14,width:112,height:112}:{left:0,top:0,width:n,height:n}).png({palette:true,effort:9}).toFile(file('brand/'+name+'.png'))
  for(const [name,c] of Object.entries({mint,navy,white:'#fff'})){
    write('brand/wallet-mark-'+name+'.svg',mono(c))
    write('brand/wallet-mark-'+name+'.png',await vector(mono(c),512))
  }
  const full=await png(master,1024)
  const dark=await png(wallet,1024)
  const fg=await padded(wallet,1024,.73)
  const themed=await padded(await vector(mono('#fff'),1024),1024,.51)
  const tint=await sharp(full).toColourspace('b-w').png().toBuffer()
  for(const [name,buf] of Object.entries({'icon':full,'ios-dark':dark,'ios-tinted':tint,'adaptive-foreground':fg,'adaptive-monochrome':themed,'notification':await vector(mono('#fff'),96),'splash':await png(wallet,1024),'favicon':await vector(fav,48)})) write('expo/'+name+'.png',buf)
  json('expo/app-fragment.json',{expo:{icon:'./icon.png',ios:{icon:{light:'./icon.png',dark:'./ios-dark.png',tinted:'./ios-tinted.png'}},android:{adaptiveIcon:{foregroundImage:'./adaptive-foreground.png',backgroundColor:navy,monochromeImage:'./adaptive-monochrome.png'}},web:{favicon:'./favicon.png'}}})
  const ios='ios/AppIcon.appiconset/'
  const images=[]
  for(const [name,buf] of [['default',full],['dark',dark],['tinted',tint]]){
    write(ios+name+'.png',buf)
    images.push({filename:name+'.png',idiom:'universal',platform:'ios',size:'1024x1024',...(name==='default'?{}:{appearances:[{appearance:'luminosity',value:name}]})})
  }
  json(ios+'Contents.json',{images,info:{author:'xcode',version:1}})
  for(const n of [20,29,40,58,60,76,80,87,120,152,167,180,1024])write('ios/sizes/icon-'+n+'.png',await png(master,n))
  const android='android/res/'
  write('android/play-store-512.png',await png(master,512))
  write(android+'values/lm_colors.xml','<resources><color name="lm_background">'+navy+'</color></resources>\n')
  for(const [name,s] of Object.entries({mdpi:1,hdpi:1.5,xhdpi:2,xxhdpi:3,xxxhdpi:4})){
    const folder=android+'mipmap-'+name+'/'
    write(folder+'ic_launcher.png',await png(master,48*s))
    write(folder+'ic_launcher_foreground.png',await png(fg,108*s))
    write(folder+'ic_launcher_monochrome.png',await png(themed,108*s))
    write(android+'drawable-'+name+'/ic_notification.png',await vector(mono('#fff'),24*s))
  }
  for(const v of [26,33]){
    write(android+'mipmap-anydpi-v'+v+'/ic_launcher.xml','<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n  <background android:drawable="@color/lm_background"/>\n  <foreground android:drawable="@mipmap/ic_launcher_foreground"/>\n'+(v>=33?'  <monochrome android:drawable="@mipmap/ic_launcher_monochrome"/>\n':'')+'</adaptive-icon>\n')
  }
  write('web/favicon.svg',fav)
  write('web/pinned-tab.svg',mono('#000'))
  for(const n of [16,32,48,64])write('web/favicon-'+n+'.png',await vector(fav,n))
  await ico('web/favicon.ico',[16,32,48])
  await ico('desktop/LibreMiles.ico',[16,24,32,48,64,128,256])
  write('web/apple-touch-icon.png',await png(master,180))
  const webicons=[]
  for(const n of [192,512])for(const purpose of ['any','maskable']){
    const src=purpose+'-'+n+'.png'
    const data=purpose==='any'?await png(master,n):await sharp(await padded(wallet,n,.94,navy)).removeAlpha().png().toBuffer()
    write('web/'+src,data)
    webicons.push({src,sizes:n+'x'+n,type:'image/png',purpose})
  }
  json('web/site.webmanifest',{name:'LibreMiles',short_name:'LibreMiles',background_color:navy,theme_color:navy,icons:webicons})
  for(const size of [16,32,128,256,512])for(const scale of [1,2]){
    const n=size*scale
    write('desktop/LibreMiles.iconset/icon_'+size+'x'+size+(scale===1?'':'@2x')+'.png',n<=32?await vector(fav,n):await png(wallet,n))
  }
}
build().catch(e=>{console.error(e);process.exitCode=1})
