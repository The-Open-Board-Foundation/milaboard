// While a restore is being prepared, the server refuses normal requests so that no
// change is made after the safety backup.
let active = false;
export const isMaintenance = () => active;
export const setMaintenance = (value: boolean) => { active = value; };
