/**
 * Copyright 2017 Google Inc. All Rights Reserved.
 *
 * Licensed under the Apache License, Version 2.0 (the 'License');
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *      http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an 'AS IS' BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

var ALGOLIA_APP_ID = '';     // Required - your Algolia app ID
var ALGOLIA_SEARCH_KEY = ''; // Optional - use only for an explicitly public index

function unauthenticated_search(query) {
  var index = algoliasearch(ALGOLIA_APP_ID, ALGOLIA_SEARCH_KEY).initIndex('notes');
  return index.search({query}).then(function(response) {
    return response.hits;
  });
}

function authenticated_search(query) {
  return firebase.auth().currentUser.getIdToken()
    .then(function(token) {
      return fetch('/search-key', {headers: {Authorization: 'Bearer ' + token}});
    })
    .then(function(response) {
      if (!response.ok) throw new Error('Search authorization failed.');
      return response.json();
    })
    .then(function(data) {
      if (!data || typeof data.key !== 'string' || !data.key) {
        throw new Error('Search authorization failed.');
      }
      return algoliasearch(ALGOLIA_APP_ID, data.key).initIndex('notes').search({query});
    })
    .then(function(response) {
      return response.hits;
    });
}

function search(query) {
  if (!ALGOLIA_APP_ID) return Promise.reject(new Error('Search is not configured.'));
  if (ALGOLIA_SEARCH_KEY) return unauthenticated_search(query);
  var auth = firebase.auth();
  return (auth.currentUser ? Promise.resolve() : auth.signInAnonymously())
    .then(function() { return authenticated_search(query); });
}

function setStatus(message) {
  document.querySelector('#status').textContent = message;
}

function setBusy(busy) {
  document.querySelector('#do-query').disabled = busy;
  document.querySelector('#do-add-note').disabled = busy;
  document.querySelector('#content').setAttribute('aria-busy', String(busy));
}

document.querySelector('#do-add-note').addEventListener('click', async function() {
  var input = document.querySelector('#note-text');
  var text = input.value;
  if (!text.trim()) { setStatus('Enter a note first.'); return; }
  setBusy(true);
  setStatus('Saving note...');
  try {
    var auth = firebase.auth();
    if (!auth.currentUser) await auth.signInAnonymously();
    await firebase.firestore().collection('notes').add({author: [auth.currentUser.uid], text});
    if (input.value === text) input.value = '';
    setStatus('Note saved.');
  } catch (error) {
    setStatus('Could not save the note. Please try again.');
  } finally {
    setBusy(false);
  }
});

document.querySelector('#do-query').addEventListener('click', async function() {
  var results = document.querySelector('#results');
  results.textContent = '';
  if (!ALGOLIA_APP_ID) { setStatus('Set ALGOLIA_APP_ID in index.js before searching.'); return; }
  setBusy(true);
  setStatus('Searching...');
  try {
    var hits = await search(document.querySelector('#query-text').value);
    results.textContent = JSON.stringify(hits, null, 2);
    setStatus('Search complete.');
  } catch (error) {
    setStatus('Search failed. Please try again.');
  } finally {
    setBusy(false);
  }
});
