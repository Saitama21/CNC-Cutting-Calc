export const rpmFor = (vc,diameter) => 1000 * vc / (Math.PI * diameter);
export const vcFor = (rpm,diameter) => Math.PI * diameter * rpm / 1000;
export const externalDepth = (initial,final) => (initial-final)/2;
export const internalDepth = (initial,final) => (final-initial)/2;
export const diameterChange = ap => ap*2;
export const threadLead = (pitch,starts) => pitch*starts;
export function radialTime(start,end,vc,cap,feedPerRev) {
  // Exact ideal integral of d(radius)/[Fn × min(cap, 1000 Vc/(πD))].
  // Split at the diameter where the limit first binds; always integrate positive path length.
  const lo=Math.min(start,end), hi=Math.max(start,end);
  const k=1000*vc/Math.PI, breakAt=k/cap;
  const cappedEnd=Math.min(hi,Math.max(lo,breakAt));
  return ((cappedEnd-lo)/cap +(hi-cappedEnd)*(hi+cappedEnd)/(2*k))/(2*feedPerRev);
}
