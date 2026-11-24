const object = (value: any) => value !== null && typeof value === 'object' && !Array.isArray(value);
export const sameOperationJson = (left: any, right: any): any => {
  if (left === right) return true;
  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left) && Array.isArray(right) && left.length === right.length
      && left.every((value, index) => sameOperationJson(value, right[index]));
  }
  if (!object(left) || !object(right)) return false;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length
    && keys.every(key => Object.hasOwn(right, key) && sameOperationJson(left[key], right[key]));
};
export const sameOperationList = (left: any, right: any) => Array.isArray(left) && Array.isArray(right)
  && sameOperationJson(left, right);
