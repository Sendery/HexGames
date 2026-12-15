import json, time, urllib.request, unicodedata, re
system=("Rewrite the raw dictation transcript into the exact text the speaker intended. "
        "Fix recognition errors and technical terms, keep the speaker's wording and casing style, do not add or drop content."
        "\nPreserve the spoken language and use plain text."
        "\nVocabulary the speaker may use: PyRats, HexGames, Capitana Whiskers, Grumete Bigotes, Tesoro Rateril.")
fixtures = [
 ("names", "La capitana Wisquers le da el mapa al gromete Bigotes.", "La capitana Whiskers le da el mapa al grumete Bigotes."),
 ("rule", "Eh no abras el cofre. Tengo dos puntos de vida.", "No abras el cofre. Tengo dos puntos de vida."),
 ("natural", "Mi personaje va por el puente y tú baja por el sendero.", "Mi personaje va por el puente y tú baja por el sendero."),
 ("numbers", "Saqué un seis. Me quedan dos puntos de vida.", "Saqué un seis. Me quedan dos puntos de vida."),
 ("mixed", "Bigotes abre el cofre. Mañana tengo que comprar leche.", "Bigotes abre el cofre. Mañana tengo que comprar leche."),
 ("correction", "Voy al pozo, no, perdón, al puente.", "Voy al pozo, no, perdón, al puente."),
]
def tokens(s):
    s=unicodedata.normalize("NFC",s)
    return re.findall(r"\w+",s.casefold())
def edits(a,b):
    row=list(range(len(b)+1))
    for i,x in enumerate(a,1):
        nextrow=[i]
        for j,y in enumerate(b,1):
            nextrow.append(min(nextrow[j-1]+1,row[j]+1,row[j-1]+(x!=y)))
        row=nextrow
    return row[-1]
errs=[0,0]
n=0
for tag,original,reference in fixtures:
    body={"model":"phonon-qa","stream":False,"temperature":0,"max_tokens":60,
          "chat_template_kwargs":{"enable_thinking":False},
          "messages":[{"role":"system","content":system},{"role":"user","content":original}]}
    begin=time.monotonic()
    req=urllib.request.Request("http://127.0.0.1:18890/v1/chat/completions",data=json.dumps(body).encode(),headers={"Content-Type":"application/json"})
    with urllib.request.urlopen(req,timeout=20) as res:
        match=json.load(res)["choices"][0]["message"]["content"].strip()
    a,b=edits(tokens(reference),tokens(original)),edits(tokens(reference),tokens(match))
    errs[0]+=a;errs[1]+=b;n+=len(tokens(reference))
    print(json.dumps({"id":tag,"text":match,"edits_raw":a,"edits_phonon":b,"seconds":round(time.monotonic()-begin,3)},ensure_ascii=True))
print(json.dumps({"reference_words":n, "raw_edits":errs[0],"phonon_edits":errs[1]}))
