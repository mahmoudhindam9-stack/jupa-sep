/**
 * Lightweight ES2022–ES2024 compatibility polyfills for older Chrome versions
 * (e.g. Chrome 87–109 on Windows 7/8 and older POS terminals).
 *
 * Specifically protects against:
 *  - `Object.hasOwn` (Chrome 93+) used by TanStack Start/Router hydration
 *  - `Array.prototype.toSorted` / `toReversed` / `toSpliced` / `with` (Chrome 110+)
 *    used by @radix-ui collection utilities
 *  - `Array.prototype.at` / `findLast` / `findLastIndex` (Chrome 92–97+)
 *  - `String.prototype.at` / `replaceAll` (Chrome 85–92+)
 *  - `Promise.withResolvers` (Chrome 119+)
 *  - `structuredClone` (Chrome 98+)
 *  - `crypto.randomUUID` (Chrome 92+ HTTPS only)
 */

export const INLINE_BROWSER_COMPAT_POLYFILL_SCRIPT = String.raw`(function(){try{
if(typeof Object.hasOwn!=="function"){Object.hasOwn=function(o,p){return Object.prototype.hasOwnProperty.call(o,p);};}
var ap=Array.prototype;
if(typeof ap.toSorted!=="function"){Object.defineProperty(ap,"toSorted",{value:function(c){return Array.prototype.slice.call(this).sort(c);},writable:true,configurable:true});}
if(typeof ap.toReversed!=="function"){Object.defineProperty(ap,"toReversed",{value:function(){return Array.prototype.slice.call(this).reverse();},writable:true,configurable:true});}
if(typeof ap.toSpliced!=="function"){Object.defineProperty(ap,"toSpliced",{value:function(s,d){var a=Array.prototype.slice.call(this);var rest=Array.prototype.slice.call(arguments,2);if(arguments.length===0)return a;if(arguments.length===1){a.splice(s);return a;}a.splice.apply(a,[s,d].concat(rest));return a;},writable:true,configurable:true});}
if(typeof ap.with!=="function"){Object.defineProperty(ap,"with",{value:function(i,v){var a=Array.prototype.slice.call(this);var idx=i<0?a.length+i:i;if(idx<0||idx>=a.length)throw new RangeError("Invalid index");a[idx]=v;return a;},writable:true,configurable:true});}
if(typeof ap.at!=="function"){Object.defineProperty(ap,"at",{value:function(n){var k=Math.trunc(n)||0;if(k<0)k+=this.length;if(k<0||k>=this.length)return undefined;return this[k];},writable:true,configurable:true});}
if(typeof ap.findLast!=="function"){Object.defineProperty(ap,"findLast",{value:function(fn,t){for(var i=this.length-1;i>=0;i--){if(fn.call(t,this[i],i,this))return this[i];}return undefined;},writable:true,configurable:true});}
if(typeof ap.findLastIndex!=="function"){Object.defineProperty(ap,"findLastIndex",{value:function(fn,t){for(var i=this.length-1;i>=0;i--){if(fn.call(t,this[i],i,this))return i;}return -1;},writable:true,configurable:true});}
var sp=String.prototype;
if(typeof sp.at!=="function"){Object.defineProperty(sp,"at",{value:function(n){var k=Math.trunc(n)||0;if(k<0)k+=this.length;if(k<0||k>=this.length)return undefined;return this.charAt(k);},writable:true,configurable:true});}
if(typeof sp.replaceAll!=="function"){Object.defineProperty(sp,"replaceAll",{value:function(s,r){if(s instanceof RegExp){if(!s.global)throw new TypeError("replaceAll requires global RegExp");return this.replace(s,r);}return this.split(String(s)).join(String(r));},writable:true,configurable:true});}
if(typeof Promise.withResolvers!=="function"){Promise.withResolvers=function(){var res,rej;var p=new Promise(function(a,b){res=a;rej=b;});return{promise:p,resolve:res,reject:rej};};}
if(typeof globalThis.structuredClone!=="function"){globalThis.structuredClone=function(v){return v===undefined?undefined:JSON.parse(JSON.stringify(v));};}
if(typeof crypto!=="undefined"&&typeof crypto.randomUUID!=="function"){try{crypto.randomUUID=function(){return"xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g,function(c){var r=(Math.random()*16)|0;return(c==="x"?r:(r&3)|8).toString(16);});};}catch(_e){}}
}catch(_err){}})();`;

export function installBrowserCompatPolyfills(): void {
  if (typeof globalThis === "undefined") return;
  try {
    if (typeof (Object as any).hasOwn !== "function") {
      (Object as any).hasOwn = (obj: object, prop: PropertyKey) =>
        Object.prototype.hasOwnProperty.call(obj, prop);
    }

    const ap = Array.prototype as any;
    if (typeof ap.toSorted !== "function") {
      Object.defineProperty(ap, "toSorted", {
        value(compareFn?: (a: any, b: any) => number) {
          return Array.prototype.slice.call(this).sort(compareFn);
        },
        writable: true,
        configurable: true,
      });
    }
    if (typeof ap.toReversed !== "function") {
      Object.defineProperty(ap, "toReversed", {
        value() {
          return Array.prototype.slice.call(this).reverse();
        },
        writable: true,
        configurable: true,
      });
    }
    if (typeof ap.toSpliced !== "function") {
      Object.defineProperty(ap, "toSpliced", {
        value(start: number, deleteCount?: number, ...items: any[]) {
          const copy = Array.prototype.slice.call(this);
          if (arguments.length === 0) return copy;
          if (arguments.length === 1) {
            copy.splice(start);
            return copy;
          }
          copy.splice(start, deleteCount as number, ...items);
          return copy;
        },
        writable: true,
        configurable: true,
      });
    }
    if (typeof ap.with !== "function") {
      Object.defineProperty(ap, "with", {
        value(index: number, value: any) {
          const copy = Array.prototype.slice.call(this);
          const actual = index < 0 ? copy.length + index : index;
          if (actual < 0 || actual >= copy.length) {
            throw new RangeError("Invalid index");
          }
          copy[actual] = value;
          return copy;
        },
        writable: true,
        configurable: true,
      });
    }
    if (typeof ap.at !== "function") {
      Object.defineProperty(ap, "at", {
        value(n: number) {
          let k = Math.trunc(n) || 0;
          if (k < 0) k += this.length;
          if (k < 0 || k >= this.length) return undefined;
          return this[k];
        },
        writable: true,
        configurable: true,
      });
    }
    if (typeof ap.findLast !== "function") {
      Object.defineProperty(ap, "findLast", {
        value(predicate: (val: any, idx: number, arr: any[]) => unknown, thisArg?: any) {
          for (let i = this.length - 1; i >= 0; i--) {
            if (predicate.call(thisArg, this[i], i, this)) return this[i];
          }
          return undefined;
        },
        writable: true,
        configurable: true,
      });
    }
    if (typeof ap.findLastIndex !== "function") {
      Object.defineProperty(ap, "findLastIndex", {
        value(predicate: (val: any, idx: number, arr: any[]) => unknown, thisArg?: any) {
          for (let i = this.length - 1; i >= 0; i--) {
            if (predicate.call(thisArg, this[i], i, this)) return i;
          }
          return -1;
        },
        writable: true,
        configurable: true,
      });
    }

    const sp = String.prototype as any;
    if (typeof sp.at !== "function") {
      Object.defineProperty(sp, "at", {
        value(n: number) {
          let k = Math.trunc(n) || 0;
          if (k < 0) k += this.length;
          if (k < 0 || k >= this.length) return undefined;
          return this.charAt(k);
        },
        writable: true,
        configurable: true,
      });
    }
    if (typeof sp.replaceAll !== "function") {
      Object.defineProperty(sp, "replaceAll", {
        value(search: string | RegExp, replacement: string) {
          if (search instanceof RegExp) {
            if (!search.global) {
              throw new TypeError("String.prototype.replaceAll called with a non-global RegExp");
            }
            return this.replace(search, replacement);
          }
          return this.split(String(search)).join(String(replacement));
        },
        writable: true,
        configurable: true,
      });
    }

    if (typeof (Promise as any).withResolvers !== "function") {
      (Promise as any).withResolvers = () => {
        let resolve!: (value: unknown) => void;
        let reject!: (reason?: unknown) => void;
        const promise = new Promise((res, rej) => {
          resolve = res;
          reject = rej;
        });
        return { promise, resolve, reject };
      };
    }

    if (typeof (globalThis as any).structuredClone !== "function") {
      (globalThis as any).structuredClone = (value: unknown) =>
        value === undefined ? undefined : JSON.parse(JSON.stringify(value));
    }

    if (typeof crypto !== "undefined" && typeof (crypto as any).randomUUID !== "function") {
      try {
        (crypto as any).randomUUID = () =>
          "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
            const r = (Math.random() * 16) | 0;
            return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
          });
      } catch {
        // Ignore read-only crypto object
      }
    }
  } catch {
    // Non-fatal
  }
}
