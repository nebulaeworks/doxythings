<?xml version='1.0' encoding='UTF-8' standalone='yes' ?>
<tagfile doxygen_version="1.18.0">
  <compound kind="file">
    <name>fixture.cpp</name>
    <path>testdata/explorer/cpp/</path>
    <filename>fixture_8cpp.html</filename>
    <class kind="class">shapes::Shape</class>
    <class kind="class">shapes::Circle</class>
    <class kind="class">shapes::Label</class>
    <class kind="class">shapes::Canvas</class>
    <namespace>shapes</namespace>
    <member kind="define">
      <type>#define</type>
      <name>MAKE_GETTER</name>
      <anchorfile>fixture_8cpp.html</anchorfile>
      <anchor>aaa1cfe25f6fbe93823ef34a3c56da326</anchor>
      <arglist>(name, value)</arglist>
    </member>
  </compound>
  <compound kind="class">
    <name>shapes::Canvas</name>
    <filename>classshapes_1_1Canvas.html</filename>
    <member kind="function">
      <type>void</type>
      <name>add</name>
      <anchorfile>classshapes_1_1Canvas.html</anchorfile>
      <anchor>ad217d5fdd6373455cbabc2aabce4225c</anchor>
      <arglist>(std::unique_ptr&lt; Shape &gt; shape)</arglist>
    </member>
    <member kind="function">
      <type>void</type>
      <name>setLabel</name>
      <anchorfile>classshapes_1_1Canvas.html</anchorfile>
      <anchor>a700dad7c086698545294c137c791b341</anchor>
      <arglist>(std::shared_ptr&lt; Label &gt; label)</arglist>
    </member>
    <member kind="function">
      <type>void</type>
      <name>observe</name>
      <anchorfile>classshapes_1_1Canvas.html</anchorfile>
      <anchor>acdfe9d30d30bd06ea4b7573e44b7475c</anchor>
      <arglist>(Circle *c)</arglist>
    </member>
    <member kind="function">
      <type>void</type>
      <name>bind</name>
      <anchorfile>classshapes_1_1Canvas.html</anchorfile>
      <anchor>a855d9ca1d9c1a755989233c260cbe5cd</anchor>
      <arglist>(Shape &amp;s)</arglist>
    </member>
    <member kind="function">
      <type>double</type>
      <name>total</name>
      <anchorfile>classshapes_1_1Canvas.html</anchorfile>
      <anchor>ada7f372793d7ee4e08bd2fc826253724</anchor>
      <arglist>() const</arglist>
    </member>
  </compound>
  <compound kind="class">
    <name>shapes::Circle</name>
    <filename>classshapes_1_1Circle.html</filename>
    <base>shapes::Shape</base>
    <member kind="function">
      <type></type>
      <name>Circle</name>
      <anchorfile>classshapes_1_1Circle.html</anchorfile>
      <anchor>acc9b2ba8641eba7a49879ea72ec3d2ab</anchor>
      <arglist>(double r)</arglist>
    </member>
    <member kind="function">
      <type>double</type>
      <name>area</name>
      <anchorfile>classshapes_1_1Circle.html</anchorfile>
      <anchor>a7cbba6ca8dba6d3fc924e409bfd590ab</anchor>
      <arglist>() const override</arglist>
    </member>
    <member kind="function">
      <type>void</type>
      <name>grow</name>
      <anchorfile>classshapes_1_1Circle.html</anchorfile>
      <anchor>aaf197108d6aa0d3da58d4d88cf366437</anchor>
      <arglist>(double by)</arglist>
    </member>
  </compound>
  <compound kind="class">
    <name>shapes::Label</name>
    <filename>classshapes_1_1Label.html</filename>
    <member kind="function">
      <type></type>
      <name>Label</name>
      <anchorfile>classshapes_1_1Label.html</anchorfile>
      <anchor>a1424f30c68fa6977de5e5ef82b4cb313</anchor>
      <arglist>(std::string text)</arglist>
    </member>
    <member kind="function">
      <type>const std::string &amp;</type>
      <name>text</name>
      <anchorfile>classshapes_1_1Label.html</anchorfile>
      <anchor>a1e94d408d077d8a34a950aec28d602bc</anchor>
      <arglist>() const</arglist>
    </member>
  </compound>
  <compound kind="class">
    <name>shapes::Shape</name>
    <filename>classshapes_1_1Shape.html</filename>
    <member kind="function" virtualness="virtual">
      <type>virtual</type>
      <name>~Shape</name>
      <anchorfile>classshapes_1_1Shape.html</anchorfile>
      <anchor>aafa2f0362c2bccf536a5fa1e91909f2a</anchor>
      <arglist>()=default</arglist>
    </member>
    <member kind="function" virtualness="pure">
      <type>virtual double</type>
      <name>area</name>
      <anchorfile>classshapes_1_1Shape.html</anchorfile>
      <anchor>ad19e724e5aa2092b7c30bf68f1dd5eda</anchor>
      <arglist>() const =0</arglist>
    </member>
  </compound>
  <compound kind="namespace">
    <name>shapes</name>
    <filename>namespaceshapes.html</filename>
    <class kind="class">shapes::Shape</class>
    <class kind="class">shapes::Circle</class>
    <class kind="class">shapes::Label</class>
    <class kind="class">shapes::Canvas</class>
    <member kind="function">
      <type>std::unique_ptr&lt; Shape &gt;</type>
      <name>makeCircle</name>
      <anchorfile>namespaceshapes.html</anchorfile>
      <anchor>a09998d11188294a1bc6eb03c0851da4d</anchor>
      <arglist>(double r)</arglist>
    </member>
    <member kind="function">
      <type>double</type>
      <name>render</name>
      <anchorfile>namespaceshapes.html</anchorfile>
      <anchor>acbadb3016b530d243d7df123bbb325c7</anchor>
      <arglist>(Canvas &amp;canvas, Label label)</arglist>
    </member>
    <member kind="function">
      <type>T</type>
      <name>twice</name>
      <anchorfile>namespaceshapes.html</anchorfile>
      <anchor>aa007f403d1a0517b4e0dfba2cfba13c1</anchor>
      <arglist>(T value)</arglist>
    </member>
    <member kind="function">
      <type>double</type>
      <name>demo</name>
      <anchorfile>namespaceshapes.html</anchorfile>
      <anchor>a4d96105dcf1e71463720b8b99f087fa2</anchor>
      <arglist>()</arglist>
    </member>
  </compound>
  <compound kind="dir">
    <name>testdata/explorer/cpp</name>
    <path>testdata/explorer/cpp/</path>
    <filename>dir_255108e5cb67b6d0e3544e2100b6d4ef.html</filename>
    <file>fixture.cpp</file>
  </compound>
  <compound kind="dir">
    <name>testdata/explorer</name>
    <path>testdata/explorer/</path>
    <filename>dir_0a89b749f93e990091d0701459348f0c.html</filename>
    <dir>testdata/explorer/cpp</dir>
  </compound>
  <compound kind="dir">
    <name>testdata</name>
    <path>testdata/</path>
    <filename>dir_4264a838ab1e3be40083ab3fd46c1232.html</filename>
    <dir>testdata/explorer</dir>
  </compound>
</tagfile>
