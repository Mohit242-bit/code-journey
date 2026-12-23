'use strict';
// The words of the trail and small helpers for sentences.
/** One stop of a trail in simple words. value: the text of the value */
function stop(s, value) {
  const what = s.name || 'the value', is = value === undefined ? '' : ` = ${value}`, v = value === undefined ? 'this' : value;
  if (s.name === 'return' && (s.kind === 'made' || s.kind === 'copied')) return `${value === undefined ? 'this' : value} is given back here`;
  switch (s.kind) {
    case 'copied': return `${what}${is} was copied here`;
    case 'made': return s.name ? `${what} became ${v} here` : `${v} was calculated here`;
    case 'given': return `${what}${is} was given to ${s.fn}() here`;
    case 'default': return `${what}${is} is the normal value of this parameter`;
    case 'new': return 'a new object is made here';
    case 'returned': return `${what}${is} was given back by ${s.fn}()`;
    case 'nothing': return `${s.fn}() ends without "return", so it gives back ${value}`;
    case 'library_gave': return s.name && s.name !== 'return' ? `${what} became ${v} here, from ${s.lib}${s.field ? '' : '()'}` : `${s.field ? `${v} is the ${s.lib} here` : `${v} was given back by ${s.lib}() here`}`;
    case 'turned': return s.name && s.name !== 'return' ? `${what}${is} was made by ${s.lib}() here` : `${v} was made by ${s.lib}() here`;
    case 'library_called': return `${what}${is} was given by ${s.lib ? s.lib + '()' : 'a library'}`;
    case 'taken': return `${what}${is} was taken from ${s.from.length < 40 ? s.from : 'the list'} here`;
    case 'missing': return s.why;
    case 'late': return `this function looks at ${s.name} when it is called. The loop is over by then, so ${s.name} is always ${v}`;
    case 'counts': return `${what}${is}: the loop counts here`;
    case 'put': return `${what}${is} was put in here`;
    case 'moved': return `${what}${is} was moved here by ${s.lib}()`;
    case 'chosen': return `${what}${is} was taken out by ${s.lib}() here`;
    case 'inside': return `${what} was changed by ${s.lib}() here`;
    case 'inside_list': return `${v} was calculated here`;
    case 'unseen': return `${what}${is}: changed by code that I cannot see`;
    case 'long_ago': return `${what}${is} was set long before. This part was not kept`;
    case 'part': return `made from ${s.name}${is}`;
    case 'decided': return `this decided that the line runs`;
    case 'thrown': return `the exception ${s.name} is thrown here`;
    case 'check': return 'this check failed';
    case 'repeats': return 'runs again and again';
    case 'setting': return s.why;
    default: return s.why || s.kind;
  }
}
module.exports = { stop };
