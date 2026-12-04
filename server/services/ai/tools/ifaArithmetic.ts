import type { Tool } from '../types.js';
/** Bounded recursive descent, no eval, no external services, no variables or exponentiation. */
export function evaluateArithmetic(expression:string):number {
 if(typeof expression!=='string'||expression.length>120)throw Error('Expression is too long');
 const compact=expression.replace(/\s/g,'');
 const tokens=compact.match(/\d+(?:\.\d+)?|[()+*/-]/g)??[];
 if(!tokens.length||tokens.join('')!==compact)throw Error('Only decimal numbers, parentheses and + - * / are supported');
 let pos=0;
 function atom(depth:number):number{
  if(depth>20)throw Error('Expression is too deeply nested');
  const token=tokens[pos++];
  if(token==='+'||token==='-')return (token==='-'?-1:1)*atom(depth+1);
  if(token==='('){const value=sum(depth+1);if(tokens[pos++]!==')')throw Error('Expected closing parenthesis');return value;}
  if(!token||!/^\d/.test(token))throw Error('Expected number');
  return Number(token);
 }
 function product(depth:number):number{
  let n=atom(depth);
  while(tokens[pos]==='*'||tokens[pos]==='/'){const op=tokens[pos++],rhs=atom(depth);if(op==='/'&&rhs===0)throw Error('Division by zero');n=op==='*'?n*rhs:n/rhs;}
  return n;
 }
 function sum(depth:number):number{
  let n=product(depth);
  while(tokens[pos]==='+'||tokens[pos]==='-'){const op=tokens[pos++],rhs=product(depth);n=op==='+'?n+rhs:n-rhs;}
  return n;
 }
 const result=sum(0);
 if(pos!==tokens.length||!Number.isFinite(result))throw Error('Invalid or non-finite expression');
 return result;
}
export const calculateArithmetic:Tool={
 definition:{name:'calculate_arithmetic',description:'Compute a numeric arithmetic expression using +, -, *, / and parentheses. No variables, code or units.',parameters:{type:'object',required:['expression'],additionalProperties:false,properties:{expression:{type:'string',maxLength:120}}}},
 async execute(input){try{return {text:String(evaluateArithmetic(input.expression))};}catch(e){return {text:'ERROR: '+(e as Error).message,isError:true};}}
};
