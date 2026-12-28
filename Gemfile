source "https://rubygems.org"

# What GitHub Pages runs, with Jekyll 3.9
gem "github-pages", group: :jekyll_plugins
gem "nokogiri", "~> 1.15.5"
gem "webrick"

# Windows
gem "eventmachine", "1.2.7", git: "https://github.com/eventmachine/eventmachine.git", tag: "v1.2.7"
gem "tzinfo-data"
gem "wdm", "~> 0.1.0" if Gem.win_platform?

group :jekyll_plugins do
  gem "jekyll-feed"
  gem "jekyll-redirect-from"
  gem "jekyll-scholar" # the papers, from _bibliography/papers.bib
  gem "jekyll-sitemap"
end
