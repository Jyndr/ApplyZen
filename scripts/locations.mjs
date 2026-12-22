import {getCountries,getStatesOfCountry,getCitiesOfState} from '@countrystatecity/countries';
import {writeFile,mkdir,copyFile,readdir} from 'node:fs/promises';
const rows=[];
for(const country of await getCountries()){
 rows.push({country:country.name,state:'',city:''});
 for(const state of await getStatesOfCountry(country.iso2)){
 rows.push({country:country.name,state:state.name,city:''});
 for(const city of await getCitiesOfState(country.iso2,state.iso2))rows.push({country:country.name,state:state.name,city:city.name});
 }
}
await writeFile('public/locations.json',JSON.stringify(rows));
await mkdir('public/location-notices',{recursive:true});
for(const file of await readdir('node_modules/@countrystatecity/countries'))if(file==='LICENSE'||file.startsWith('NOTICE'))await copyFile('node_modules/@countrystatecity/countries/'+file,'public/location-notices/'+file);
console.log('Local location catalog generated:',rows.length,'rows');
