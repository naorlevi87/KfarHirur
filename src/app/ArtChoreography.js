// Combinatorial choreography: every gesture is curated, but the cast and timing
// are chosen anew. A shuffle-bag avoids immediately repeating the lead move.
const rand = (a,b) => a+Math.random()*(b-a);
export function shuffled(items) {
  const result=[...items];
  for(let i=result.length-1;i>0;i--){
    const j=Math.floor(Math.random()*(i+1));[result[i],result[j]]=[result[j],result[i]];
  }
  return result;
}
const MOVES = [
  {name:'rabbit-hole', bend:.24, spin:55, tilt:20, axis:'Y'},
  {name:'cartwheel', bend:-.36, spin:190, tilt:-15, axis:'X'},
  {name:'pendulum', bend:.48, spin:-80, tilt:28, axis:'Y'},
  {name:'tumbling', bend:-.18, spin:240, tilt:35, axis:'X'},
  {name:'boomerang', bend:.65, spin:-120, tilt:-28, axis:'Y'},
  {name:'spiral', bend:-.55, spin:290, tilt:20, axis:'Y'},
  {name:'curtsy', bend:.28, spin:-40, tilt:-32, axis:'X'},
  {name:'sidewind', bend:-.46, spin:100, tilt:35, axis:'Y'},
];
const POCKETS = [[.23,.28],[.79,.31],[.18,.56],[.82,.59],[.28,.70],[.73,.72]];
let bag=[], previous=null, previousName=-1, previousButton=-1;
const otherThan = (n,old) => {
  const choices=Array.from({length:n},(_,i)=>i).filter(i=>i!==old);
  return choices[Math.floor(Math.random()*choices.length)];
};
export function createChoreography() {
  if(!bag.length){
    bag=shuffled(MOVES);
    if(bag[0]===previous)[bag[0],bag[1]]=[bag[1],bag[0]];
  }
  const lead=bag.shift();previous=lead;
  const nameVariant=otherThan(5,previousName);previousName=nameVariant;
  const buttonVariant=otherThan(4,previousButton);previousButton=buttonVariant;
  const count=Math.random()<.32?4:3;
  const pockets=shuffled(POCKETS), extras=shuffled(MOVES.filter(m=>m!==lead));
  const slots=Array.from({length:count},(_,i)=>({
    ...(i===0?lead:extras[i-1]),
    x:i===0?rand(.40,.60):pockets[i-1][0]+rand(-.035,.035),
    y:i===0?rand(.36,.46):pockets[i-1][1]+rand(-.035,.035),
    size:i===0?rand(112,145):rand(38,68),
    delay:i===0?0:Math.round(rand(55,215)),
    direction:Math.random()<.5?-1:1,
  }));
  return {signature:`${lead.name}/${nameVariant}/${buttonVariant}`,nameVariant,buttonVariant,count,slots,
    points:[[.12,.12],[.88,.35],[.25,.67],[.70,.19],[.90,.91]].map(([x,y],i)=>[
      Math.max(.04,Math.min(.96,x+rand(-.15,.15))),Math.max(.04,Math.min(.96,y+rand(-.12,.12))),i===0?0:rand(.06,.25)
    ]),
    phase:rand(0,Math.PI*2),wordPhase:rand(0,Math.PI*2),
  };
}
