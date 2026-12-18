import { COLORS, isBuilding } from '../../catalog'
import type { Point, View } from '../../model'
import { canvas, clamp, line, path } from './draw'
import { terrainColor } from './land'

/** The overview has the same orientation as the field, but twice its
 * vertical aspect. This keeps the entire map available as a click target. */
export class Overview {
  private texture: HTMLCanvasElement
  private count=0
  private fog:number[]=[]
  constructor(private target:HTMLCanvasElement, size:number) {
    this.texture=canvas(size,size)
    this.count=size
    target.width=target.height=420
    target.style.touchAction='none'
  }
  at(clientX:number,clientY:number):Point {
    const rect=this.target.getBoundingClientRect()
    const u=(clientX-rect.left)/rect.width-.5
    const v=(clientY-rect.top)/rect.height-.5
    const n=this.count
    return {x:clamp((u+v+.5)*n-.5,0,n-1),y:clamp((v-u+.5)*n-.5,0,n-1)}
  }
  draw(view:View,cam:Point,w:number,h:number) {
    const n=this.count
    // A surrender can reveal the whole map without advancing the tick.
    if(view.fog.some((v,i)=>v!==this.fog[i])) {
      this.fog=view.fog.slice()
      const d=this.texture.getContext('2d')!
      for(let i=0;i<view.fog.length;i++) {
        const x=i%n,y=Math.floor(i/n)
        d.fillStyle=view.fog[i]===0?'#101b28':terrainColor(view.board.tiles[i])
        d.fillRect(x,y,1,1)
        if(view.fog[i]===1) {
          d.fillStyle='#14263a97'
          d.fillRect(x,y,1,1)
        }
      }
    }
    const c=this.target.getContext('2d')!
    const s=this.target.width
    c.save()
    c.clearRect(0,0,s,s)
    const a=s/(2*n)
    path(c,[0,s/2,s/2,0,s,s/2,s/2,s,0,s/2])
    c.clip()
    c.save()
    c.transform(a,a,-a,a,s/2,0)
    c.drawImage(this.texture,0,0)
    c.restore()
    for(const e of view.entities) {
      const x=s/2+(e.x-e.y)*a,y=(e.x+e.y+1)*a
      const r=e.kind==='hall'?10 : e.hero || isBuilding(e.kind)?7 : e.kind==='tree'?2 : 5
      if(e.kind!=='tree'){
        c.fillStyle='#12202b'
        c.fillRect(x-r-2,y-r-2,r*2+4,r*2+4)
      }
      c.fillStyle=COLORS[e.owner] ?? ({tree:'#244e31',mine:'#ffdd68',merchant:'#ffe8db',monster:'#ff8544'} as Record<string,string>)[e.kind]
      c.fillRect(x-r,y-r,r*2,r*2)
      if(e.hero || e.kind==='hall') {
        c.fillStyle='#fff7d3'
        c.fillRect(x-3,y-3,6,6)
      }
    }
    const x=s/2+cam.x*a/48,y=a+cam.y*a/24
    const rw=w*a/48,rh=h*a/24
    c.strokeStyle='#fff8dfdd'
    c.lineWidth=3
    c.strokeRect(x-rw/2,y-rh/2,rw,rh)
    line(c,'#d1ae6b',6,0,s/2,s/2,0,s,s/2,s/2,s,0,s/2)
    c.restore()
  }
}
