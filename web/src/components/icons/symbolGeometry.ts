// Original vector geometry on a 24-unit optical grid. The 5-point star
// rounds each outer and inner corner independently instead of rounding the
// stroke of a sharp polygon. Shared shape keeps favorite states aligned.
type Point = { x: number; y: number };
const fmt = (n:number) => Number(n.toFixed(3));
const at = (a:Point,b:Point,d:number):Point => {
  const length=Math.hypot(b.x-a.x,b.y-a.y);
  const k=Math.min(.45,d/length);
  return {x:a.x+(b.x-a.x)*k,y:a.y+(b.y-a.y)*k};
};
export function roundedFavoriteStar(): string {
  const vertices=Array.from({length:10},(_,i)=>{
    const angle=-Math.PI/2+i*Math.PI/5, radius=i%2===0?10.35:4.83;
    return {x:12+Math.cos(angle)*radius,y:12.35+Math.sin(angle)*radius};
  });
  const rounded=vertices.map((v,i)=>{
    const trim=i%2===0?.65:.30;
    return {v,from:at(v,vertices[(i+9)%10]!,trim),to:at(v,vertices[(i+1)%10]!,trim)};
  });
  const point=(p:Point)=>`${fmt(p.x)} ${fmt(p.y)}`;
  return rounded.map(({v,from,to},i)=>`${i===0?"M":"L"}${point(from)}Q${point(v)} ${point(to)}`).join("")+"Z";
}
export const FAVORITE_STAR_PATH=roundedFavoriteStar();
