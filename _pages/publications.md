---
layout: default
title: "Publications"
description: "Publications by Jixuan Leng."
permalink: /publications/
---
<div class="page">
  <header class="list-head">
    <h1>{{ page.title }}</h1>
    <div class="years" data-years data-glass data-rim="15" data-depth="36" data-tint="0.5" role="group" aria-label="Filter by year" hidden></div>
  </header>
  <div class="archive" data-archive data-papers data-view="all">
    {% bibliography --group_by year --group_order descending --template pub-page %}
  </div>
</div>
