project = "Dagerbot"
root_doc = "index"
exclude_patterns = ["_build", "legal/*.txt"]

templates_path = ["_templates"]
html_theme = "alabaster"
html_theme_options = {
    "page_width": "64em",
    "sidebar_width": "15em",
    "fixed_sidebar": "true",
    "font_size": "inherit",
}
html_static_path = ["_static"]
html_sidebars = {
    "**": ["about.html", "searchbox.html", "toc.html"],
}
html_show_copyright = False
html_show_sphinx = False

pygments_style = "sphinx"
highlight_language = "none"
smartquotes_action = "q"
