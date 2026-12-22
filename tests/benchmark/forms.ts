import {rng} from './corpus';
const structures=['form','section','table','cards','dialog','drawer','shadow','fieldset','list','deep'] as const;
const behaviors=['plain','reverse','existing','required','hidden','delayed','replacement','validation','conditional','multistep'] as const;
/** Expected values are declared here, without invoking the extension's parser. */
export function formScenario(index:number,seed=20261222) {
 const random=rng(seed+index), structure=structures[index%structures.length], behavior=behaviors[Math.floor(index/structures.length)%behaviors.length];
 const id=`control-${Math.floor(random()*1e9)}`;
 const name=`<label for="${id}">Full name</label><input id="${id}" data-oracle="name" ${behavior==='required'?'required':''} ${behavior==='existing'?'value="User supplied"':''}>`;
 const email='<label>Email address<input data-oracle="email" type="email"></label>';
 let fields=behavior==='reverse'?email+name:name+email;
 if(structure==='table')fields=`<table><tr><td>${name}</td><td>${email}</td></tr></table>`;
 if(structure==='cards')fields=`<article><section>${name}</section><section>${email}</section></article>`;
 if(structure==='fieldset')fields=`<fieldset><legend>Applicant contact information</legend>${fields}</fieldset>`;
 if(structure==='list')fields=`<ul><li>${name}</li><li>${email}</li></ul>`;
 if(structure==='deep')fields='<div>'.repeat(12)+fields+'</div>'.repeat(12);
 let content=structure==='form'?`<form onsubmit="return false">${fields}</form>`:fields;
 if(structure==='dialog')content=`<dialog open>${fields}</dialog>`;
 if(structure==='drawer')content=`<aside role="region" aria-label="Application">${fields}</aside>`;
 if(structure==='section')content=`<section><h2>Candidate details</h2>${fields}</section>`;
 let script='';
 if(structure==='shadow'){content='<div id="host"></div>';script+=`document.querySelector('#host').attachShadow({mode:'open'}).innerHTML=${JSON.stringify(fields)};`;}
 const root=structure==='shadow'?"document.querySelector('#host').shadowRoot":'document';
 if(behavior==='hidden')content+='<input type="hidden" name="email" value="never-overwrite">';
 if(behavior==='delayed')script+=`const delayed=${root}.querySelector('[data-oracle=email]');delayed.parentElement.hidden=true;setTimeout(()=>delayed.parentElement.hidden=false,250);`;
 if(behavior==='replacement')script+=`const replaced=${root}.querySelector('[data-oracle=email]');setTimeout(()=>replaced.replaceWith(replaced.cloneNode(true)),250);`;
 if(behavior==='validation')script+=`${root}.querySelector('[data-oracle=name]').maxLength=40;`;
 if(behavior==='conditional'||behavior==='multistep')script+=`const later=${root}.querySelector('[data-oracle=email]');later.parentElement.hidden=true;const next=document.createElement('button');next.textContent='Continue';next.type='button';next.onclick=()=>{later.parentElement.hidden=false;next.remove()};document.body.append(next);`;
 return {id:`${structure}-${behavior}`,structure,behavior,html:`<!doctype html><meta charset="utf-8"><title>Synthetic application</title><h1>Apply for internship</h1>${content}<script>${script}</script>`,expected:{name:behavior==='existing'?'User supplied':'Asha Rao',email:'synthetic0@example.test'}};
}
